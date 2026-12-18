document.getElementById('out').textContent = JSON.stringify({tz: Intl.DateTimeFormat().resolvedOptions().timeZone, off: new Date().getTimezoneOffset()});
