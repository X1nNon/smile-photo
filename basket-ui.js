// Thumbnails are separate from print-quality originals. Decode one image at a time
// when importing a batch, and keep the small preview with the item across pages.
const photoFormats = ['10 × 15 см', '15 × 20 см', '20 × 30 см'];
const make = (tag, text = '', className = '') => {
  const node = document.createElement(tag);
  if (text !== '') node.textContent = text;
  if (className) node.className = className;
  return node;
};
function icon(id) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  svg.setAttribute('class','icon'); svg.setAttribute('aria-hidden','true');
  use.setAttribute('href','#' + id); svg.append(use);
  return svg;
}
function iconButton(id, label, className) {
  const button = make('button','',className);
  button.type = 'button'; button.title = label; button.setAttribute('aria-label',label); button.append(icon(id));
  return button;
}
function plural(count, one, few, many) {
  const ends = count % 100, digit = count % 10;
  return count + ' ' + (ends >= 11 && ends <= 14 ? many : digit === 1 ? one : digit >= 2 && digit <= 4 ? few : many);
}
const pieces = n => plural(n,'отпечаток','отпечатка','отпечатков');
const sets = n => plural(n,'комплект','комплекта','комплектов');
const digitalFiles = n => plural(n,'файл','файла','файлов');
const photos = n => plural(n,'фотография','фотографии','фотографий');
const positions = n => plural(n,'позиция','позиции','позиций');
const sampleAssets = document.querySelector('#basket-view').dataset.assets;
const giftSamples = new Map([
  ['mug', {image:'mug.webp',caption:'Принт на кружке',alt:'Белая кружка с принтом Петербурга на закате'}],
  ['shirt', {image:'shirt.webp',caption:'Принт на футболке',alt:'Белая футболка с принтом Петербурга на закате'}],
]);
const giftCollection = {image:'gifts-1080.webp',caption:'Пример принта',alt:'Петербургский пейзаж на сувенирах Smile'};
const documentSamples = new Map([
  ['Паспорт РФ', {key:'domestic', portrait:'portrait.webp'}],
  ['Загранпаспорт', {key:'international', portrait:'documents/international.webp'}],
  ['Виза', {key:'visa', portrait:'documents/visa.webp'}],
  ['Студенческий билет', {key:'student', portrait:'documents/student.webp'}],
  ['Медкнижка', {key:'medical', portrait:'documents/medical.webp'}],
  ['Военный билет', {key:'military', portrait:'documents/military.webp'}],
  ['Пенсионное удостоверение', {key:'pension', portrait:'documents/pension.webp'}],
  ['Служебное удостоверение', {key:'staff', portrait:'documents/staff.webp'}],
  ['30 × 40 мм', {size:[30,40], portrait:'documents/student.webp'}],
  ['40 × 60 мм', {size:[40,60], portrait:'documents/staff.webp'}],
  ['60 × 90 мм', {size:[60,90], portrait:'documents/medical.webp'}],
  ['90 × 120 мм', {size:[90,120], portrait:'documents/visa.webp'}],
]);
function photoError(file) {
  if (!file.size || file.size > 8*1024*1024) return 'Нужен непустой файл до 8 МБ.';
  const types = {jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'};
  const expected = types[file.name.split('.').pop().toLowerCase()];
  return !expected || (file.type && expected !== file.type) ? 'Подойдут JPG, PNG или WebP.' : '';
}
async function thumbnail(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url; await img.decode();
    const scale = Math.min(1,440 / Math.max(img.naturalWidth,img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height = Math.max(1,Math.round(img.naturalHeight*scale));
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    return await new Promise(resolve => canvas.toBlob(resolve,'image/webp',0.83));
  } finally { URL.revokeObjectURL(url); }
}
async function preparePhotos(files, onProgress) {
  if (files.length > cartStore.maxLines) throw Error('За раз можно выбрать до ' + cartStore.maxLines + ' фотографий.');
  const ready = [], skipped = [];
  for (const [index,file] of files.entries()) {
    onProgress('Готовим снимок ' + (index+1) + ' из ' + files.length + '…');
    let problem = photoError(file);
    if (!problem) {
      try { ready.push({file,thumb:await thumbnail(file)}); }
      catch { problem = 'Не удалось открыть изображение.'; }
    }
    if (problem) skipped.push(file.name + ': ' + problem);
  }
  const warning = skipped.length ? 'Пропущено: ' + skipped.slice(0,2).join(' ') + (skipped.length>2?' Ещё файлов: '+(skipped.length-2)+'.':'') : '';
  if (!ready.length) throw Error(warning || 'Выберите фотографии.');
  return {ready, warning};
}
const thumbUrls = new Map();
function releaseImage(img) {
  const url = thumbUrls.get(img);
  if (url) URL.revokeObjectURL(url);
  thumbUrls.delete(img);
}
new MutationObserver(() => {
  for (const img of thumbUrls.keys()) if (!img.isConnected) releaseImage(img);
}).observe(document.body,{childList:true,subtree:true});
function artwork(item, className = 'line-art') {
  const frame = make('div','',className);
  if (!item.file && (item.kind === 'cards' || item.kind === 'retouch')) {
    const img = new Image();
    const useSample = item.kind === 'retouch' && ['light','studio','wear','restore','scan'].includes(item.sample);
    img.src = sampleAssets + (useSample ? 'sample-' + item.sample + '.webp' : item.kind + '-catalog.webp');
    img.alt = '';
    frame.classList.add('service-sample');
    frame.append(img);
    return frame;
  }
  if (item.kind === 'documents' || item.kind === 'gifts') {
    const img = new Image();
    img.alt = '';
    frame.classList.add('service-sample');
    if (item.kind === 'documents') {
      const name = Object.fromEntries(item.rows)['Документ'];
      img.src = sampleAssets + (documentSamples.get(name)?.portrait || 'portrait.webp');
    } else {
      img.src = sampleAssets + (giftSamples.get(item.serviceId) || giftCollection).image;
    }
    frame.append(img);
    return frame;
  }
  if (item.kind === 'copies') {
    frame.classList.add('copy-art');
    frame.append(make('i'));
    return frame;
  }
  const blob = item.thumb || item.file;
  if (blob && (item.thumb || /\.(jpe?g|webp|png)$/i.test(item.file?.name || ''))) {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    thumbUrls.set(img,url); img.alt = ''; img.decoding = 'async'; img.loading = 'lazy';
    img.onload = () => releaseImage(img);
    img.onerror = () => { releaseImage(img); img.replaceWith(icon('prints')); };
    img.src = url; frame.append(img);
  } else {
    frame.classList.add('art-placeholder'); frame.append(icon(item.file ? 'file' : 'document'));
    frame.append(make('span',item.file?.name.toLowerCase().endsWith('.pdf') ? 'PDF' : item.kind === 'documents' ? 'Документ' : 'Услуга'));
  }
  return frame;
}
function printParams(item) {
  const values = Object.fromEntries(item.rows);
  return [values['Размер'],values['Бумага'],values['Ориентация']];
}
function quantityUnit(item) {
  if (item.kind === 'cards') return {label:'Тиражи',format:n => plural(n,'тираж','тиража','тиражей')};
  if (item.kind === 'retouch') return {label:'Снимки',format:photos};
  if (item.kind === 'prints') return {label:'Копии', format:pieces};
  if (item.kind === 'documents') {
    const mode = Object.fromEntries(item.rows)['Получение'];
    if (mode === 'Печать своего фото') return {label:'Количество', format:n => n + ' шт.'};
    const digital = mode === 'Цифровой файл';
    return digital ? {label:'Файлы',format:digitalFiles} : {label:'Комплекты',format:sets};
  }
  return {label:'Количество', format:n => n + ' шт.'};
}
