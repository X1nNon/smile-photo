// One basket per tab and site. Keep file blobs across page navigation as well as reloads.
const cartStore = (() => {
  const legacyEndpoint = document.querySelector('#checkout-form').dataset;
  const legacy = legacyEndpoint.endpoint && !legacyEndpoint.uploadEndpoint;
  const maxLines = legacy ? 20 : 60;
  const maxBytes = (legacy ? 16 : 200) * 1024 * 1024;
  const lifetime = 24 * 60 * 60 * 1000;
  let connection;
  let key;
  const empty = () => ({items: [], updated: Date.now(), pending: null});
  function connect() {
    const scope = new URL('./', location.href).pathname;
    const name = 'smile-basket-v2:' + scope;
    if (!key) {
      key = sessionStorage.getItem(name) || crypto.randomUUID();
      sessionStorage.setItem(name, key);
    }
    if (!connection) connection = new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('baskets');
      request.onerror = () => { connection = null; reject(request.error); };
      request.onsuccess = () => {
        const db = request.result;
        const sweep = db.transaction('baskets', 'readwrite').objectStore('baskets').openCursor();
        sweep.onsuccess = () => {
          const cursor = sweep.result;
          if (!cursor) return;
          if (cursor.value.updated < Date.now() - lifetime) cursor.delete();
          cursor.continue();
        };
        resolve(db);
      };
    });
    return connection;
  }
  async function access(change) {
    const db = await connect();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('baskets', change ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('baskets');
      const get = store.get(key);
      let basket, reason;
      get.onsuccess = () => {
        basket = get.result || empty();
        if (!change) return;
        try {
          change(basket);
          if (basket.items.length > maxLines) throw Error('В один заказ можно добавить до ' + maxLines + ' позиций.');
          const total = basket.items.reduce((sum, item) => sum + (item.file?.size || 0), 0);
          if (total > maxBytes) throw Error('Файлы одного заказа должны занимать не больше ' + maxBytes / 1024 / 1024 + ' МБ.');
          basket.updated = Date.now();
          if (basket.items.length) store.put(basket, key);
          else store.delete(key);
        } catch (error) { reason = error; transaction.abort(); }
      };
      transaction.oncomplete = () => resolve(basket);
      transaction.onabort = () => reject(reason || Error('Не удалось сохранить корзину на устройстве. Проверьте свободное место.'));
      transaction.onerror = () => {};
    });
  }
  return {maxLines, maxBytes, read: () => access(), update: access};
})();
