/** A picture of a milestone, drawn on this device, to share or save. Nothing is uploaded by the app. */
export async function shareCard(title: string, lines: string[]): Promise<'shared' | 'saved' | 'failed'> {
  const S = 1080;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  if (!g) return 'failed';
  g.fillStyle = '#0e0f0c';
  g.fillRect(0, 0, S, S);
  const glow = g.createRadialGradient(S / 2, 0, 0, S / 2, 0, S * 0.9);
  glow.addColorStop(0, 'rgba(198,244,50,0.28)');
  glow.addColorStop(1, 'rgba(198,244,50,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, S, S);
  // Six strings across the lower third.
  for (let i = 0; i < 6; i++) {
    g.strokeStyle = i < 3 ? 'rgba(199,159,92,0.55)' : 'rgba(217,217,210,0.45)';
    g.lineWidth = 7 - i;
    g.beginPath();
    g.moveTo(0, 760 + i * 44);
    g.lineTo(S, 760 + i * 44);
    g.stroke();
  }
  g.fillStyle = '#f2f3ee';
  g.font = '600 44px Inter, system-ui, sans-serif';
  g.fillText('Shift', 80, 130);
  g.fillStyle = '#c6f432';
  g.beginPath();
  g.arc(206, 118, 9, 0, Math.PI * 2);
  g.fill();
  g.font = '700 124px Inter, system-ui, sans-serif';
  let y = 380;
  for (const part of wrap(g, title, S - 160)) {
    g.fillText(part, 80, y);
    y += 140;
  }
  g.fillStyle = '#f2f3ee';
  g.font = '500 46px Inter, system-ui, sans-serif';
  for (const l of lines) {
    g.fillText(l, 80, y + 10);
    y += 66;
  }
  const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, 'image/png'));
  if (!blob) return 'failed';
  const file = new File([blob], 'shift.png', { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Shift', text: [title, ...lines].join(' · ') });
      return 'shared';
    }
  } catch {
    return 'failed'; // the share sheet was closed
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'shift.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'saved';
}

function wrap(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(' ')) {
    const next = line ? `${line} ${w}` : w;
    if (g.measureText(next).width > max && line) {
      out.push(line);
      line = w;
    } else line = next;
  }
  if (line) out.push(line);
  return out.slice(0, 3);
}
