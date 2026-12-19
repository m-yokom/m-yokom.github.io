// 公式サイトの共通スクリプト（ストアのボタン）。
//
// Ao8 Line の public_site/ao8line/assets/site.js（../ao8pline/）が元。
//
// APP_STORE_URL は App Store Connect で登録した本作の Apple ID のページ（Apple ID 6845914404。2026-12-11 登録）。
// 配信前はストアのページが開けないので、RELEASED が false の間は「近日配信」と表示する。
// 2026-12-19 配信開始に合わせて RELEASED を true にした。
const RELEASED = true;
const APP_STORE_URL = RELEASED ? 'https://apps.apple.com/jp/app/id6845914404' : '';

// Apex of 8（連携先）の App Store のページ
const AO8_APP_STORE_URL = 'https://apps.apple.com/jp/app/id6827018106';

const ASSETS_BASE = new URL('.', document.currentScript.src);

function setupStoreButtons() {
  document.querySelectorAll('[data-store="ios"]').forEach((el) => {
    if (APP_STORE_URL) {
      el.href = APP_STORE_URL;
      el.removeAttribute('aria-disabled');
      el.className = 'store-badge-link';
      el.replaceChildren(
        Object.assign(document.createElement('img'), {
          // Apple のマーケティングリソースの公式バッジ（改変しない）
          src: new URL('badges/app_store_ja.svg', ASSETS_BASE).href,
          alt: 'App Storeからダウンロード',
          className: 'store-badge',
        }),
      );
    } else {
      el.removeAttribute('href');
      el.setAttribute('aria-disabled', 'true');
      el.textContent = 'App Store（近日配信）';
    }
  });
  document.querySelectorAll('[data-store="ao8"]').forEach((el) => { el.href = AO8_APP_STORE_URL; });
}

document.addEventListener('DOMContentLoaded', setupStoreButtons);
