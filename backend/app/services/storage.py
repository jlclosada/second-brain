import hashlib
import re
import uuid
from pathlib import Path

from app.config import get_settings


def safe_name(filename: str) -> str:
    name = Path(filename or "documento").name
    name = re.sub(r"[^\w.\- ]+", "_", name, flags=re.UNICODE).strip() or "documento"
    return name[:150]


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def save_original(item_id: uuid.UUID, filename: str, data: bytes) -> Path:
    """Guarda el original intacto en data/files/<id>/<nombre>."""
    folder = get_settings().files_dir / str(item_id)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / safe_name(filename)
    path.write_bytes(data)
    return path


def prune_empty(folder: Path) -> None:
    """Quita la carpeta <id>/ de una subida si se ha quedado vacía. Nunca toca carpetas
    fuera de data/files (las de tu vault, como Adjuntos/Facturas, se quedan)."""
    files_dir = get_settings().files_dir.resolve()
    try:
        folder = folder.resolve()
    except OSError:
        return
    if folder.parent == files_dir and folder.is_dir() and not any(folder.iterdir()):
        folder.rmdir()


def delete_original(path: str) -> None:
    p = Path(path)
    if p.exists():
        p.unlink()
    prune_empty(p.parent)


def locate(path: str, filename: str, sha: str, size: int) -> Path | None:
    """El original, aunque lo hayas movido o renombrado en el Finder dentro de Adjuntos/.

    Primero la ruta guardada; si ya no está, se busca en Adjuntos/ un archivo del mismo
    tamaño y con el mismo contenido (sha256), empezando por los que conservan el nombre.
    Devuelve None si ha desaparecido de verdad."""
    p = Path(path)
    if p.is_file():
        return p
    from app.services import vault

    root = vault.root()
    attachments = root / vault.ATTACHMENTS if root else None
    if attachments is None or not attachments.is_dir():
        return None
    same_size = [f for f in attachments.rglob("*") if f.is_file() and f.stat().st_size == size]
    for f in sorted(same_size, key=lambda f: f.name != filename):
        if sha256(f.read_bytes()) == sha:
            return f
    return None
