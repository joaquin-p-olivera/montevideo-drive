"""Exercise full recovery publication on certified geometry without fetching images."""
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

import regional_adaptive_backfill as job
from regional_world import read, require


def simulated_votes(tasks):
    votes = {}
    for task in tasks:
        for wid in task.selected:
            support, anchor = job.retry.vote_support(task.sector["walls"][wid], task.archived[wid]["views"])
            keys = [anchor, *sorted(support.keys() - {anchor})]
            votes[wid] = [dict(id=key, samples=support[key], chroma=[1.,1.,1.], rel=1.,
                               rotation=True, captured_at=1531000000000, xy=[i*3., 0.], brick=0.)
                          for i,key in enumerate(keys)]
    return votes


def check(data):
    world = data/"world"
    seed = data/"seed"
    prior = job.review.sealed(data/"prior"/"observations.json")
    revision = prior["worldRevision"]
    job.regional_archive.verify_world(world, revision)
    catalog = read(world/"world.json")
    tiles = {t["id"]: t for t in catalog["tiles"]}
    owners = job.regional_facades.owned(catalog, world)
    before, _, targets = job.adaptive.queue(seed/"index", prior, tiles, revision, 24, 96, 12)
    tasks = job.prepare(data/"archives", prior, targets)
    votes = simulated_votes(tasks)
    require(len(votes) == 7 and sum(len(keys) for t in tasks for keys in t.selected.values()) == 19,
            "Unexpected historical scope")
    receipt = job.campaign.seal({"base":prior["revision"], "votes":votes,
                                 "sources":{k:v[0] for k,v in job.SOURCES.items()}})
    # Synthetic votes never leave this temporary directory or enter a workflow artifact.
    with TemporaryDirectory() as tmp:
        args = SimpleNamespace(world=world, seed=seed, out=Path(tmp)/"test",
                               revision=revision, cache=Path(tmp)/"cache")
        job.publish(args, tiles, owners, prior, before, tasks, receipt)
        after = job.review.sealed(args.out/"observations.json")
        _, plan, remaining = job.adaptive.queue(args.out/"index", after, tiles, revision, 24, 96, 12)
        require(plan == read(args.out/"queue.json") and not job.prepare(data/"archives", after, remaining),
                "Repeated backfill or unstable queue")
        print("Synthetic backfill on certified geometry", len(tiles), "sectors,", len(votes), "new walls")


if __name__ == "__main__":
    check(Path("data"))
