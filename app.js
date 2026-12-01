const dialog = document.querySelector('#contact');

function setQuestion(subject, question) {
  document.querySelector('#message').textContent = question;
  document.querySelector('#email').href = 'mailto:fotosmile30@bk.ru?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(question);
  document.querySelector('#copy-status').textContent = '';
}

function askSalon(subject, question) {
  setQuestion(subject, question);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else location.href = document.querySelector('#email').href;
}

dialog.querySelector('.dismiss').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => {
  const box = dialog.getBoundingClientRect();
  if (event.target === dialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)) dialog.close();
});
document.querySelector('#copy').addEventListener('click', async () => {
  const message = document.querySelector('#message');
  const status = document.querySelector('#copy-status');
  try {
    await navigator.clipboard.writeText(message.textContent);
    status.textContent = 'Вопрос скопирован';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(message);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    status.textContent = 'Текст выделен. Выберите «Копировать».';
  }
});

const bench = document.querySelector('.workbench');
if (bench) {
  const doc = document.querySelector('#doc');
  const formats = {
    print: { label: 'Отпечатки', request: 'Хочу получить отпечатки.' },
    file: { label: 'Цифровой файл', request: 'Хочу получить цифровой файл.' },
    both: { label: 'Отпечатки + файл', request: 'Хочу получить отпечатки и цифровой файл.' }
  };
  function updateCard() {
    const selected = doc.selectedOptions[0];
    const mode = bench.querySelector('input[name="format"]:checked').value;
    const format = formats[mode];
    bench.dataset.format = mode;
    document.querySelector('#result-document').textContent = selected.value;
    document.querySelector('#result-format').textContent = format.label;
    return ['Фото ' + selected.dataset.request, 'Здравствуйте! Мне нужно фото ' + selected.dataset.request + '. ' + format.request + ' Подскажите, пожалуйста, сколько будет стоить такой комплект и когда его можно получить на проспекте Славы?'];
  }
  bench.addEventListener('change', updateCard);
  window.addEventListener('pageshow', updateCard);
  document.querySelector('#ask').addEventListener('click', event => {
    event.preventDefault();
    askSalon(...updateCard());
  });
  updateCard();
}
