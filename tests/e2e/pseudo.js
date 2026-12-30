// 見た目で当てる（Issue #98）のテスト用：架空の擬似カードを描く・撮りかたを変えた画像にする
// どちらも page.evaluate の中で動く関数（外の変数を使わない）。作品・企業とは関係のない、図形だけの絵
const drawCard = (seed) => {
  const W = 500, H = 700;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  let s = seed * 7919 + 13;
  const r = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const hue = Math.floor(r() * 360);
  x.fillStyle = `hsl(${(hue + 180) % 360},35%,25%)`; x.fillRect(0, 0, W, H); // ふち（共通のわく）
  const g = x.createLinearGradient(0, 0, W * r(), H);
  g.addColorStop(0, `hsl(${hue},75%,${40 + r() * 25}%)`); g.addColorStop(1, `hsl(${(hue + 60 + r() * 120) % 360},70%,${35 + r() * 30}%)`);
  x.fillStyle = g; x.fillRect(30, 30, W - 60, 440);
  for (let k = 0; k < 6; k++) { // 絵の中の図形
    x.fillStyle = `hsl(${Math.floor(r() * 360)},${50 + r() * 40}%,${25 + r() * 55}%)`;
    const cx = 60 + r() * 380, cy = 60 + r() * 380, rad = 30 + r() * 90;
    x.beginPath();
    if (k % 2) x.arc(cx, cy, rad, 0, 7); else x.rect(cx - rad, cy - rad * 0.7, rad * 2, rad * 1.4);
    x.fill();
  }
  x.fillStyle = '#f4efe2'; x.fillRect(30, 490, W - 60, 60); // 名前の帯
  x.fillStyle = '#222'; x.font = 'bold 34px sans-serif'; x.textBaseline = 'middle';
  x.fillText('QX-' + String(seed).padStart(3, '0'), 44, 520);
  x.fillStyle = `hsl(${(hue + 90) % 360},40%,85%)`; x.fillRect(30, 570, W - 60, 100); // 説明らんの代わりの色の面
  return cv.toDataURL('image/png').split(',')[1];
};

// 撮りかたを変える。opt＝{ deg, bright(1 = そのまま), blur(px), band(0〜1 の強さ), bandAt(0〜1) }
const shoot = async (b64, opt) => {
  const img = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = 'data:image/png;base64,' + b64; });
  const W = img.width, H = img.height;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  x.fillStyle = '#555'; x.fillRect(0, 0, W, H);
  x.save();
  x.filter = `brightness(${opt.bright ?? 1}) blur(${opt.blur ?? 0}px)`;
  x.translate(W / 2, H / 2); x.rotate(((opt.deg ?? 0) * Math.PI) / 180); x.scale(1.04, 1.04); // ととのえたあとの写真のように、ほぼ全面がカード（すみに少し地が見える）
  x.drawImage(img, -W / 2, -H / 2);
  x.restore();
  if (opt.band) { // 白い反射の帯（ななめ）
    x.save();
    x.translate(W / 2, H * (opt.bandAt ?? 0.5)); x.rotate(-0.5);
    const g = x.createLinearGradient(0, -45, 0, 45);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, `rgba(255,255,255,${opt.band})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(-W, -45, W * 2, 90);
    x.restore();
  }
  return cv.toDataURL('image/png').split(',')[1];
};
module.exports = { drawCard, shoot };
