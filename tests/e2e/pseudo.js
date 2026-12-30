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

// 同じシリーズ風の擬似カード（Issue #106）：枠・帯・色合いは全部共通。真ん中の絵（自作の図形 1 つ）と番号だけがちがう
// 本物の「同じシリーズのカード」は、登録していないカードが似て見えて「確か」になりやすい。その状況を、図形だけで作る
const drawSeriesCard = (n) => {
  const W = 500, H = 700;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  x.fillStyle = '#2b2f4a'; x.fillRect(0, 0, W, H); // 共通のふち
  const g = x.createLinearGradient(0, 30, 0, 470);
  g.addColorStop(0, '#5b6bd6'); g.addColorStop(1, '#8a5bc4');
  x.fillStyle = g; x.fillRect(30, 30, W - 60, 440); // 共通の絵のわく
  // 真ん中の絵：種類・色・向きをカードごとにちがえる
  const hues = [20, 140, 50, 190, 330, 100];
  const hue = hues[(n - 1) % hues.length], kind = (n - 1) % 6;
  x.save();
  x.translate(250, 250);
  x.scale(1.55, 1.55); // 絵のわくの大部分を占める大きさ
  x.rotate(((((n * 37) % 60) - 30) * Math.PI) / 180);
  x.fillStyle = `hsl(${hue},80%,58%)`;
  x.strokeStyle = `hsl(${(hue + 40) % 360},70%,30%)`; x.lineWidth = 10;
  x.beginPath();
  if (kind === 0) x.arc(0, 0, 120, 0, 7);
  else if (kind === 1) x.rect(-110, -110, 220, 220);
  else if (kind === 2) { x.moveTo(0, -130); x.lineTo(125, 100); x.lineTo(-125, 100); x.closePath(); }
  else if (kind === 3) { for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5, r = i % 2 ? 55 : 135; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); }
  else if (kind === 4) x.rect(-140, -60, 280, 120);
  else x.ellipse(0, 0, 70, 140, 0, 0, 7);
  x.fill(); x.stroke();
  x.fillStyle = `hsl(${(hue + 180) % 360},70%,85%)`;
  x.beginPath(); x.arc(0, 0, 32, 0, 7); x.fill();
  x.restore();
  x.fillStyle = '#f4efe2'; x.fillRect(30, 490, W - 60, 60); // 共通の名前の帯
  x.fillStyle = '#222'; x.font = 'bold 34px sans-serif'; x.textBaseline = 'middle';
  x.fillText('QX-' + String(n).padStart(3, '0'), 44, 520);
  x.fillStyle = '#d9d2f2'; x.fillRect(30, 570, W - 60, 100); // 共通の下の面
  return cv.toDataURL('image/png').split(',')[1];
};
module.exports = { drawCard, shoot, drawSeriesCard };
