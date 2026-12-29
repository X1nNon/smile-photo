"""Build the GitHub Pages preview and the installable WordPress site from the same templates."""
import json
import os
import re
from hashlib import sha256
from pathlib import Path
from shutil import copy2, copytree
from zipfile import ZipFile, ZIP_DEFLATED

from jinja2 import Environment, FileSystemLoader, StrictUndefined, select_autoescape
from markupsafe import Markup

ROOT = Path(__file__).resolve().parent
DEST = ROOT / os.environ.get("SMILE_OUTPUT_DIR", "dist")
ENDPOINT = os.environ.get("SMILE_ORDERS_ENDPOINT", "")
if ENDPOINT and (not ENDPOINT.startswith("/") or ENDPOINT.startswith("//") or "\\" in ENDPOINT):
    raise ValueError("Укажите путь к WordPress на том же домене")
PAGES = [
    ("index", "Фотосалон Smile на проспекте Славы", "Фото на документы, фотопечать, печать А4 из файла и сувениры в Купчино. Адрес, цены и контакты фотосалона Smile."),
    ("documents", "Фото на документы", "Выберите документ и способ получения снимков в фотосалоне Smile."),
    ("prints", "Печать фотографий", "Сравните размеры отпечатков и примерьте свой снимок для печати."),
    ("copies", "Печать и сканирование", "Печать документов А4 из файла, сканирование, ламинирование и брошюровка в фотосалоне Smile."),
    ("gifts", "Печать на сувенирах", "Кружки и футболки с вашим рисунком или фотографией на проспекте Славы."),
    ("cards", "Печать визиток 90 × 50 мм", "Выберите тираж от 100 до 1 000 визиток, ламинацию и макет. Рассчитайте стоимость печати в фотосалоне Smile в Купчино."),
    ("retouch", "Ретушь и восстановление фотографий", "Ретушь, восстановление старых фотографий, колоризация и сканирование 600 dpi в фотосалоне Smile на проспекте Славы."),
    ("privacy", "Политика конфиденциальности", "Как фотосалон Smile обрабатывает и защищает персональные данные."),
    ("consent", "Согласие на обработку персональных данных", "Условия обработки данных при оформлении заказа в фотосалоне Smile."),
]
env = Environment(loader=FileSystemLoader(ROOT / "templates"), autoescape=select_autoescape(["html"]), undefined=StrictUndefined)
catalog = json.loads((ROOT / "content/catalog.json").read_text(encoding="utf-8"))
for entries in ([catalog["document"], catalog["prints"], catalog["cards"], catalog["retouch"]], catalog["copies"], catalog["gifts"]):
    for entry in entries:
        tariff = catalog["tariffs"].get(entry["id"])
        if tariff:
            prices = [price for rates in tariff["variants"].values() for price in rates]
            for rates in tariff["variants"].values():
                step_count = len(tariff["steps"])
                valid_count = 0 < len(rates) <= step_count if entry["id"] == "document" else len(rates) == step_count
                if not valid_count or any(type(rate) is not int or rate < 1 for rate in rates):
                    raise ValueError("Проверьте тарифы услуги " + entry["id"])
            fixed = list(tariff.get("fixed", {}).values())
            low = min(prices + fixed)
            high = max([max(prices) + sum(tariff.get("extras", {}).values()), *fixed])
            bounds = [low] if low == high else [low, high]
            entry["price"] = "–".join(f"{value:,}".replace(",", " ") for value in bounds) + " ₽"
            if entry["id"] in ("cards", "retouch"):
                entry["price"] = "от " + f"{min(prices):,}".replace(",", " ") + " ₽"
        if not all(isinstance(entry.get(key), str) and entry[key].strip() for key in ("id", "title", "detail", "price")):
            raise ValueError("Заполните код, название, описание и цену каждой услуги")
    if len({entry["id"] for entry in entries}) != len(entries):
        raise ValueError("Коды услуг в разделе должны быть уникальны")
DEST.mkdir(parents=True, exist_ok=True)
copytree(ROOT / "assets", DEST / "assets", dirs_exist_ok=True)
public_files = ("styles.css", "site.css", "cart.css", "app.js", "pricing.js", "order.js", "studio.js", "cart-store.js", "basket-ui.js", "smile-card.pdf")
for name in public_files:
    copy2(ROOT / name, DEST / name)


asset_versions = {name: sha256((DEST / name).read_bytes()).hexdigest()[:12]
                  for name in public_files if name.endswith((".css", ".js"))}


def version_assets(html):
    for name, version in asset_versions.items():
        html = html.replace(name + '"', name + '?v=' + version + '"')
    return html


def page_html(slug, title, description, wordpress=False):
    template = "service.html" if slug in ("copies", "gifts") else slug + ".html"

    def field(group, key):
        if wordpress:
            return Markup("<?= esc_attr($catalog['%s']['%s']) ?>" % (group, key))
        return catalog[group][key]

    endpoint = Markup("<?= esc_url(rest_url('smile/v4/orders')) ?>") if wordpress else ENDPOINT
    html = env.get_template(template).render(slug=slug, title=title, description=description, catalog=catalog,
        orders_endpoint=endpoint, wp_build=wordpress, field=field,
        upload_endpoint=Markup("<?= esc_url(rest_url('smile/v3/artwork')) ?>") if wordpress else "")
    if not wordpress:
        return version_assets(html)
    asset_url = "<?= esc_url($assets) ?>"
    html = html.replace("https://x1nnon.github.io/smile-photo/assets/", asset_url + "assets/")
    html = html.replace("https://x1nnon.github.io/smile-photo/documents.html", "?smile_page=documents")
    html = re.sub(r'(?<=[=" ])assets/', lambda _: asset_url + 'assets/', html)
    for name in public_files:
        html = html.replace('="' + name + '"', '="' + asset_url + name + '"')
    home = "<?= esc_url(trailingslashit(home_url())) ?>"
    html = html.replace('href="./', 'href="' + home)
    html = re.sub(r'href="(documents|prints|copies|gifts|cards|retouch|privacy|consent)\.html"', lambda m: 'href="' + home + '?smile_page=' + m[1] + '"', html)
    return "<?php defined('ABSPATH') || exit; ?>\n" + version_assets(html)


with ZipFile(DEST / "smile-orders.zip", "w", ZIP_DEFLATED) as plugin:
    plugin.write(ROOT / "wordpress/smile-orders/max-ca.pem", "smile-orders/max-ca.pem")
    for php in sorted((ROOT / "wordpress/smile-orders").glob("*.php")):
        plugin.write(php, "smile-orders/" + php.name)
    for name in public_files:
        plugin.write(DEST / name, "smile-orders/site/" + name)
    for asset in sorted((ROOT / "assets").rglob("*")):
        if asset.is_file():
            plugin.write(asset, "smile-orders/site/" + asset.relative_to(ROOT).as_posix())
    plugin.writestr("smile-orders/site/catalog.json", json.dumps(catalog, ensure_ascii=False))
    for slug, title, description in PAGES:
        (DEST / (slug + ".html")).write_text(page_html(slug, title, description), encoding="utf-8")
        plugin.writestr("smile-orders/site/" + slug + ".php", page_html(slug, title, description, True))
preview = json.loads((ROOT / "wordpress/preview.json").read_text(encoding="utf-8"))
preview["steps"].append({"step": "runPHP", "code": (ROOT / "wordpress/preview-order.php").read_text(encoding="utf-8")})
(DEST / "wordpress-preview.json").write_text(json.dumps(preview, ensure_ascii=False, indent=2), encoding="utf-8")
print(f"Собрано страниц: {len(PAGES)}. Пакет WordPress: {DEST / 'smile-orders.zip'}")
