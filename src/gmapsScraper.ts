import puppeteer, { Browser } from 'puppeteer-core';
import fs from 'fs';
import pc from 'picocolors';

const POSSIBLE_BROWSER_PATHS = [
  process.env.PUPPETEER_EXECUTABLE_PATH || '',
  process.env.CHROME_BIN || '',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
  '/snap/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

function getExecutablePath(): string {
  for (const p of POSSIBLE_BROWSER_PATHS) {
    if (p && fs.existsSync(p)) {
      return p;
    }
  }
  throw new Error(
    'Tidak dapat menemukan executable Chrome atau Chromium di sistem. Di Linux VPS, jalankan: sudo apt-get install -y google-chrome-stable atau chromium-browser'
  );
}

function upgradeGooglePhotoQuality(url: string): string {
  if (!url) return '';
  // Ubah parameter size menjadi ukuran high-res (1200x800)
  return url
    .replace(/=w\d+-h\d+[^?&]*/, '=w1200-h800-k-no')
    .replace(/=s\d+[^?&]*/, '=s1200')
    .replace(/=w\d+[^?&]*/, '=w1200-h800-k-no');
}

export async function scrapeGmapsPhotos(
  targetUrlOrSearch: string,
  maxPhotos = 6
): Promise<string[]> {
  const executablePath = getExecutablePath();
  let browser: Browser | null = null;

  const url = targetUrlOrSearch.startsWith('http')
    ? targetUrlOrSearch
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(targetUrlOrSearch)}`;

  try {
    browser = await puppeteer.launch({
      executablePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--lang=id-ID,id,en',
      ],
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1366, height: 768 });
    await page.setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    );

    // Navigasi ke Google Maps
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });

    // Tunggu hingga ada gambar Google Usercontent termuat
    await page
      .waitForSelector('img[src*="googleusercontent.com"]', { timeout: 8000 })
      .catch(() => {});

    // Coba klik tombol "Foto" jika ada agar galeri foto makanan/tempat terbuka
    const photoTabClicked = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const photoBtn = buttons.find(
        (b) =>
          b.innerText.toLowerCase().includes('foto') ||
          b.getAttribute('aria-label')?.toLowerCase().includes('foto') ||
          b.getAttribute('aria-label')?.toLowerCase().includes('photos')
      );
      if (photoBtn) {
        photoBtn.click();
        return true;
      }
      return false;
    });

    if (photoTabClicked) {
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 2000)));
    } else {
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1500)));
    }

    // Ambil semua URL gambar berdomain googleusercontent.com
    const rawImageUrls: string[] = await page.evaluate(() => {
      const urls: string[] = [];

      // 1. Dari elemen img
      const imgs = Array.from(document.querySelectorAll('img'));
      imgs.forEach((img) => {
        const src = img.src || img.getAttribute('src') || '';
        if (
          (src.includes('googleusercontent.com/p/') || src.includes('googleusercontent.com/gps-cs-s/')) &&
          !src.includes('contrib') && // bukan foto profil user
          !src.includes('=w36-h36') &&
          !src.includes('=w24-h24')
        ) {
          urls.push(src);
        }
      });

      // 2. Dari background-image style
      const elementsWithBg = Array.from(document.querySelectorAll('div, span, button, a'));
      elementsWithBg.forEach((el) => {
        const bg = (el as HTMLElement).style?.backgroundImage || '';
        const match = bg.match(/url\(["']?(https:\/\/[^"')]+googleusercontent\.com\/[^"')]+)["']?\)/);
        if (match && match[1]) {
          const src = match[1];
          if (!src.includes('contrib') && !src.includes('=w36-h36')) {
            urls.push(src);
          }
        }
      });

      return urls;
    });

    // Filter duplikat & format ke resolusi tinggi
    const uniqueUrls: string[] = [];
    const seenIds = new Set<string>();

    for (const rawUrl of rawImageUrls) {
      // Ambil id foto unik (misal /p/AF1Qip... atau /gps-cs-s/...)
      const idMatch = rawUrl.match(/(?:googleusercontent\.com\/)(?:p\/|gps-cs-s\/)([^=/]+)/);
      const photoId = idMatch ? idMatch[1] : rawUrl.split('=')[0];

      if (!seenIds.has(photoId)) {
        seenIds.add(photoId);
        uniqueUrls.push(upgradeGooglePhotoQuality(rawUrl));
      }

      if (uniqueUrls.length >= maxPhotos) {
        break;
      }
    }

    return uniqueUrls;
  } catch (err: any) {
    console.warn(pc.yellow(`   ⚠️ Chromium Gmaps Photo Scraper warning: ${err.message}`));
    return [];
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

