export function createPreview(container, pieces) {
  const cells = Array.from({ length: 16 }, () => document.createElement('span'));
  container.replaceChildren(...cells);
  let previous;
  return type => {
    if (type === previous) return;
    previous = type;
    container.dataset.pieceType = type ?? '';
    container.setAttribute('aria-label', type ? `다음 블록 ${type}` : '다음 블록 없음');
    for (const cell of cells) cell.style.backgroundColor = '';
    if (!type) return;
    const { color, rotations } = pieces[type];
    const shape = rotations[0];
    const width = Math.max(...shape.map(([x]) => x)) + 1;
    const minY = Math.min(...shape.map(([, y]) => y));
    const height = Math.max(...shape.map(([, y]) => y)) - minY + 1;
    const col = Math.floor((4 - width) / 2);
    const row = Math.floor((4 - height) / 2) - minY;
    for (const [x, y] of shape) cells[(row + y) * 4 + col + x].style.backgroundColor = color;
  };
}
