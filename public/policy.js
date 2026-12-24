document.getElementById('clear-drafts')?.addEventListener('click', () => {
  try {
    for (const storage of [localStorage, sessionStorage])
      for (const key of Object.keys(storage))
        if (key.startsWith('sillygon:') || key.startsWith('aisculpt:')) storage.removeItem(key);
    document.getElementById('clear-result').textContent =
      'Local Sillygon drafts and viewer state cleared. Public models and ChatGPT history are unchanged.';
  } catch {
    document.getElementById('clear-result').textContent =
      'Storage is unavailable. Clear site data in your browser settings.';
  }
});
