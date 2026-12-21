import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene } from 'three';
import { Car } from '../src/player.js';
import { buildCarModel } from '../src/carmodels.js';
import { carMaterials, setCarLightsNight } from '../src/cars.js';
import { OnFoot } from '../src/on-foot.mjs';
import { vehicleBody } from '../src/vehicle-contact.mjs';

for (const type of ['sedan', 'suv', 'hatch', 'van', null]) {
  test(`${type ?? 'fallback'} keeps its low beam outside the body and below shop signs`, () => {
    const model = type && buildCarModel(type);
    const car = new Car({}, new Scene(), model, type);
    const light = car.headlight;
    const origin = light.position;
    const target = light.target.position;
    const pitch = Math.atan2(target.y - origin.y, target.x - origin.x);
    assert.ok(origin.y > 0.5 && origin.y < 1);
    car.mesh.traverse((o) => {
      if (!o.isMesh || o.material === carMaterials.contact) return;
      o.geometry.computeBoundingBox();
      assert.ok(o.geometry.boundingBox.max.x < origin.x);
    });
    // Test on level ground at the distance of the reported storefront.
    const top = origin.y + 16 * Math.tan(pitch + light.angle);
    assert.ok(top < 2);
    assert.ok(pitch + light.angle > Math.atan2(-origin.y, 25));
    assert.ok(pitch - light.angle < Math.atan2(-origin.y, 2));
    assert.equal(light.intensity, 0);
    car.setNight(1);
    // Bound on-axis irradiance before surface response. These targets
    // distinguish the near-bumper glare fix from simply dimming all ranges.
    const at = (d) => (light.intensity * (1 - (d / light.distance) ** 4) ** 2) / d ** light.decay;
    assert.ok(at(2) < 18);
    assert.ok(at(25) > 6);
    car.parked = true;
    car.setNight(0.8);
    assert.equal(light.intensity, 0);
    assert.equal(car.lampMat.emissiveIntensity, 0);
    assert.equal(car.tailMat.emissiveIntensity, 0);
    car.setNight(0);
    car.parked = false;
    assert.equal(light.intensity, 0);
  });
}

test('only a successful exit turns the player lights off, independently of traffic', () => {
  const scene = new Scene(),
    camera = new PerspectiveCamera();
  const ground = { heightAt: () => 2, roofAt: () => 0 };
  const car = new Car(ground, scene, buildCarModel('suv'), 'suv');
  car.vehicleShape = vehicleBody(0, 0, 0);
  car.vehicles = [];
  car.z = 2;
  const foot = new OnFoot(car, {}, scene);
  const input = { down: () => false };
  setCarLightsNight(1);
  car.setNight(1);
  const power = car.headlight.intensity;
  car.v = 5;
  assert.ok(foot.exit(camera, input));
  assert.equal(car.headlight.intensity, power);
  car.v = 0;
  assert.equal(foot.exit(camera, input), null);
  assert.equal(car.headlight.intensity, 0);
  assert.ok(carMaterials.front.emissiveIntensity > 0 && carMaterials.rear.emissiveIntensity > 0);
  assert.equal(car.lampMat.onBeforeCompile, carMaterials.front.onBeforeCompile);
  assert.equal(car.lampMat.customProgramCacheKey(), carMaterials.front.customProgramCacheKey());
  car.setNight(0.5);
  assert.equal(foot.enter(camera), null);
  assert.equal(car.headlight.intensity, power / 2);
  assert.ok(car.lampMat.emissiveIntensity > 0 && car.tailMat.emissiveIntensity > 0);
  setCarLightsNight(0);
});
