const dialog = document.querySelector('#contact');
const checkout = document.querySelector('#checkout-form');
const receipt = document.querySelector('#receipt');
const upload = document.querySelector('#design-file');
const replyTo = document.querySelector('#reply-to');
const note = document.querySelector('#order-note');
const submitOrder = document.querySelector('#checkout-submit');
const live = Boolean(checkout.dataset.endpoint);
const fileLimit = 8 * 1024 * 1024;
const imageTypes = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
let selection, file, sourceFile, ticket, rejectedFile = '', sending = false;
const initialButton = submitOrder.textContent;

function fillDetails(target, entries) {
  const cells = entries.flatMap(([label, value]) => {
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    return [term, description];
  });
  target.replaceChildren(...cells);
}

function showFile(next) {
  if (next !== file) ticket = null;
  file = next;
  const label = document.querySelector('#attach-text');
  label.textContent = file ? file.name + ' · ' + Math.max(1, Math.ceil(file.size / 1024)) + ' КБ' : 'Выбрать файл';
  document.querySelector('#remove-file').hidden = !file;
}

function fileError(candidate) {
  if (!candidate) return selection.required ? 'Добавьте файл для печати.' : '';
  const ext = candidate.name.split('.').pop().toLowerCase();
  if (!Object.hasOwn(selection.types, ext) || (candidate.type && candidate.type !== selection.types[ext])) return 'Этот формат не подходит. Выберите один из форматов, указанных под кнопкой.';
  if (!candidate.size || candidate.size > fileLimit) return 'Нужен непустой файл размером до 8 МБ.';
  return '';
}

function fileMessage(message) {
  document.querySelector('#file-error').textContent = message;
  upload.setAttribute('aria-invalid', String(Boolean(message)));
}

function openCheckout({kind, service, rows, previewFile = null}) {
  if (sending) return;
  if (!selection || selection.service !== service || selection.kind !== kind) {
    showFile(null);
    rejectedFile = '';
    sourceFile = null;
    upload.value = '';
    ticket = null;
  }
  if (!selection || JSON.stringify(rows) !== JSON.stringify(selection.rows)) ticket = null;
  const types = {...imageTypes};
  if (kind === 'copies' || kind === 'gifts') types.pdf = 'application/pdf';
  if (kind === 'gifts') delete types.webp;
  selection = {kind, service, rows, types, required: kind === 'prints' || kind === 'gifts'};
  upload.accept = Object.keys(types).map(ext => '.' + ext).join(',');
  if (previewFile !== sourceFile) {
    sourceFile = previewFile;
    upload.value = '';
    rejectedFile = previewFile ? fileError(previewFile) : '';
    showFile(rejectedFile ? null : previewFile);
  }
  document.querySelector('#remove-file').hidden = !file && !rejectedFile;
  fileMessage(rejectedFile);
  document.querySelector('#file-rule').textContent = (kind === 'gifts' ? 'JPG, PNG или PDF' : kind === 'copies' ? 'JPG, PNG, WebP или PDF' : 'JPG, PNG или WebP') + ', до 8 МБ.';
  document.querySelector('#file-optional').textContent = selection.required ? '' : 'по желанию';
  document.querySelector('#checkout-service').textContent = service;
  fillDetails(document.querySelector('#checkout-details'), rows);
  document.querySelector('#submit-error').textContent = '';
  checkout.hidden = false;
  receipt.hidden = true;
  dialog.showModal();
  document.querySelector('#checkout-title').focus();
}

upload.addEventListener('change', () => {
  const next = upload.files[0];
  if (!next) return;
  rejectedFile = fileError(next);
  showFile(rejectedFile ? null : next);
  document.querySelector('#remove-file').hidden = false;
  fileMessage(rejectedFile);
  upload.value = '';
});
document.querySelector('#remove-file').addEventListener('click', () => {
  rejectedFile = '';
  showFile(null);
  upload.value = '';
  fileMessage('');
  upload.focus();
});
checkout.addEventListener('input', () => {
  ticket = null;
  replyTo.setCustomValidity('');
  document.querySelector('#submit-error').textContent = '';
});

function closeOrder() { if (!sending) dialog.close(); }
dialog.querySelector('.dismiss').addEventListener('click', closeOrder);
dialog.addEventListener('cancel', event => { if (sending) event.preventDefault(); });
dialog.addEventListener('click', event => {
  const rect = dialog.getBoundingClientRect();
  if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) closeOrder();
});

function showReceipt(reference) {
  const entries = [...selection.rows];
  if (file) entries.push(['Файл', file.name]);
  if (replyTo.value.trim()) entries.push(['Связь', replyTo.value.trim()]);
  if (note.value.trim()) entries.push(['Комментарий', note.value.trim()]);
  document.querySelector('#receipt-title').textContent = reference ? 'Заказ ' + reference + ' принят' : 'Так выглядит заявка';
  document.querySelector('#receipt-note').textContent = reference ? 'Салон получил заказ и свяжется с вами, чтобы подтвердить цену и срок.' : 'Демонстрационный просмотр. Данные и файл остались на вашем устройстве.';
  document.querySelector('#receipt-service').textContent = selection.service;
  fillDetails(document.querySelector('#receipt-details'), entries);
  checkout.hidden = true;
  receipt.hidden = false;
  document.querySelector('#receipt-back').textContent = reference ? 'Закрыть' : 'Вернуться к форме';
  document.querySelector('#receipt-title').focus();
}
document.querySelector('#receipt-back').addEventListener('click', () => {
  if (live) return closeOrder();
  receipt.hidden = true;
  checkout.hidden = false;
  document.querySelector('#checkout-title').focus();
});

checkout.addEventListener('submit', async event => {
  event.preventDefault();
  if (sending || !selection) return;
  const error = rejectedFile || fileError(file);
  fileMessage(error);
  if (error) { upload.focus(); return; }
  const contact = replyTo.value.trim();
  const phone = contact.replace(/[()\s-]/g, '');
  if ((live || contact) && !(/^\+?\d{7,15}$/.test(phone) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact))) {
    replyTo.setCustomValidity('Укажите телефон с кодом города или электронную почту.');
    replyTo.reportValidity();
    return;
  }
  if (!live) { showReceipt(null); return; }
  ticket ||= crypto.randomUUID();
  const data = new FormData();
  for (const [key, value] of Object.entries({ticket, kind:selection.kind, service:selection.service, details:JSON.stringify(selection.rows), contact, note:note.value.trim()})) data.set(key, value);
  if (file) data.set('artwork', file, file.name);
  sending = true;
  const controls = Array.from(checkout.elements);
  controls.forEach(control => { control.disabled = true; });
  submitOrder.textContent = 'Отправляем…';
  document.querySelector('#submit-error').textContent = '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch(checkout.dataset.endpoint, {method:'POST', body:data, credentials:'omit', headers:{'X-Smile-Order':'1'}, signal:controller.signal});
    const result = await response.json();
    if (!response.ok || !/^SM-[0-9]+$/.test(result.reference)) throw new Error(result.message || 'Не удалось подтвердить отправку. Попробуйте ещё раз.');
    showReceipt(result.reference);
    checkout.reset();
    file = null; sourceFile = null; selection = null; ticket = null;
  } catch (failure) {
    document.querySelector('#submit-error').textContent = failure instanceof TypeError || failure.name === 'AbortError' || failure instanceof SyntaxError ? 'Нет подтверждения от салона. Проверьте соединение и повторите отправку.' : failure.message;
  } finally {
    clearTimeout(timer);
    controls.forEach(control => { control.disabled = false; });
    submitOrder.textContent = initialButton;
    sending = false;
  }
});

const bench = document.querySelector('.workbench');
if (bench) {
  const doc = document.querySelector('#doc');
  const formats = {print:'Отпечатки', file:'Цифровой файл', both:'Отпечатки + файл'};
  function updateCard() {
    const mode = bench.querySelector('input[name="format"]:checked').value;
    bench.dataset.format = mode;
    document.querySelector('#result-document').textContent = doc.value;
    document.querySelector('#result-format').textContent = formats[mode];
    return [['Документ',doc.value],['Получение',formats[mode]]];
  }
  bench.addEventListener('change', updateCard);
  window.addEventListener('pageshow', updateCard);
  document.querySelector('#ask').addEventListener('click', event => {
    event.preventDefault();
    openCheckout({kind:'documents',service:'Фото на документы',rows:updateCard()});
  });
  updateCard();
}
