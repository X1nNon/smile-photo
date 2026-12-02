"""Build a static site from the editable salon catalogue."""
import json
import os
from pathlib import Path
from shutil import copy2, copytree

from jinja2 import Environment, FileSystemLoader, StrictUndefined, select_autoescape

ROOT = Path(__file__).resolve().parent
DEST = ROOT / os.environ.get("SMILE_OUTPUT_DIR", "dist")
ORDERS_ENDPOINT = os.environ.get("SMILE_ORDERS_ENDPOINT", "")
if ORDERS_ENDPOINT and (not ORDERS_ENDPOINT.startswith("/") or ORDERS_ENDPOINT.startswith("//") or "\\" in ORDERS_ENDPOINT):
    raise ValueError("Укажите путь к WordPress на том же домене")
PAGES = [
    ("index", "Фотосалон Smile на проспекте Славы", "Фото на документы, фотопечать, копирование и сувениры в Купчино. Адрес, цены и контакты фотосалона Smile."),
    ("documents", "Фото на документы", "Выберите документ и способ получения снимков в фотосалоне Smile."),
    ("prints", "Печать фотографий", "Сравните размеры отпечатков и примерьте свой снимок для печати."),
    ("copies", "Копии и сканирование", "Копирование и сканирование А4, брошюровка. Выберите услугу и узнайте срок."),
    ("gifts", "Печать на сувенирах", "Кружки и футболки с вашим рисунком или фотографией на проспекте Славы."),
]
env = Environment(loader=FileSystemLoader(ROOT / "templates"), autoescape=select_autoescape(["html"]), undefined=StrictUndefined)
catalog = json.loads((ROOT / "content/catalog.json").read_text(encoding="utf-8"))
groups = [
    ("Фото", "documents.html", [catalog["document"]]),
    ("Фото", "prints.html", [catalog["prints"]]),
    ("Копицентр", "copies.html", catalog["copies"]),
    ("Сувениры", "gifts.html", catalog["gifts"]),
]
for _, _, entries in groups:
    for entry in entries:
        if not all(isinstance(entry.get(key), str) and entry[key].strip() for key in ("title", "detail", "price")):
            raise ValueError("Заполните название, описание и цену каждой услуги")
DEST.mkdir(exist_ok=True)
copytree(ROOT / "assets", DEST / "assets", dirs_exist_ok=True)
for name in ("styles.css", "site.css", "app.js", "order.js", "smile-card.pdf"):
    copy2(ROOT / name, DEST / name)
for slug, title, description in PAGES:
    template = "service.html" if slug in ("copies", "gifts") else slug + ".html"
    html = env.get_template(template).render(slug=slug, title=title, description=description, catalog=catalog, groups=groups, orders_endpoint=ORDERS_ENDPOINT)
    (DEST / (slug + ".html")).write_text(html, encoding="utf-8")
print(f"Собрано страниц: {len(PAGES)}")
