# Montevideo Drive

Dot coordina el piloto. Antes de editar, leé el [protocolo](docs/coordination/README.md)
y los [roles](docs/coordination/roles.md). Confirmá por mensaje directo la tarea,
su único responsable y su rama. Revisá dependencias, reservas, issues y PR existentes.

Compará el SHA local con el de `main` remoto. El juego usa Babylon.js en
[web](web/package.json). Conservá el trabajo ajeno y verificá cada entrega
con evidencia reproducible. Mantené secretos y guiones inéditos fuera de GitHub.

Solo Joaquín hace merge. Sin auto-merge ni cambios de permisos, protección de
ramas o workflows en el piloto. Cada push a `main` activa [Pages](.github/workflows/pages.yml),
incluso si solo cambia documentación.
