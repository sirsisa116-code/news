// 画面の明るさ。描画前に決めてちらつきを防ぐため、headで最初に読み込む
(() => {
  const KEY = 'market-news:theme';
  const device = matchMedia('(prefers-color-scheme: dark)');
  const get = () => {
    try {
      const v = localStorage.getItem(KEY);
      return v === 'light' || v === 'dark' ? v : 'auto';
    } catch {
      return 'auto';
    }
  };
  let choice = get();
  const apply = () => {
    const dark = choice === 'dark' || (choice === 'auto' && device.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').content = dark ? '#0f1417' : '#edf1f4';
  };
  apply();
  device.addEventListener('change', apply);
  addEventListener('storage', (e) => { if (e.key === KEY) { choice = get(); apply(); } });
  window.theme = {
    get: () => choice,
    set(v) {
      choice = v;
      try { localStorage.setItem(KEY, v); } catch { /* 保存できなくても表示は切り替える */ }
      apply();
    },
  };
})();
