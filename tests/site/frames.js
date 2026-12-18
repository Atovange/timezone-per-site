window.addEventListener('load', () => {
  const blank = document.createElement('iframe');
  document.body.append(blank);
  setTimeout(() => {
    document.getElementById('out').textContent = JSON.stringify({
      top: Intl.DateTimeFormat().resolvedOptions().timeZone,
      child: document.getElementById('same').contentWindow.childTz,
      blank: blank.contentWindow.Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  }, 300);
});
