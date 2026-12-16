// Axis-aligned rectangles in floor-plan units. Table seats, counts and map
// architecture take precedence over labels. A marker never displaces a table.
function intersects(a, b, gap) {
  return a.x < b.x + b.width + gap && a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap && a.y + a.height + gap > b.y;
}

function slots({ anchors, sizes, bounds }, obstacles, gap) {
  const available = [];
  for (const { width, height, variant } of sizes) {
    for (const table of anchors) {
      const cx = table.x + table.width / 2;
      const cy = table.y + table.height / 2;
      const right = cx < bounds.x + bounds.width / 2;
      const candidates = [
        { side: "right", x: table.x + table.width + gap, y: cy - height / 2 },
        { side: "left", x: table.x - width - gap, y: cy - height / 2 },
        { side: "below", x: cx - width / 2, y: table.y + table.height + gap },
        { side: "above", x: cx - width / 2, y: table.y - height - gap },
      ];
      if (!right) [candidates[0], candidates[1]] = [candidates[1], candidates[0]];
      // Try the centre first. Along a row of closely spaced tables the
      // stem can meet either end of a card while still pointing at its table.
      for (const shift of [0, -1, 1]) {
        for (const candidate of candidates) {
          const horizontal = candidate.side === "left" || candidate.side === "right";
          const box = { ...candidate, width, height, variant, tableId: table.id };
          const axis = horizontal ? "y" : "x";
          const size = horizontal ? "height" : "width";
          const offset = shift * Math.max(0, box[size] / 2 - gap * 1.5);
          const limit = bounds[axis] + bounds[size] - box[size];
          box[axis] = Math.max(bounds[axis], Math.min(box[axis] + offset, limit));
          if (box.x < bounds.x || box.y < bounds.y ||
              box.x + width > bounds.x + bounds.width || box.y + height > bounds.y + bounds.height ||
              obstacles.some(obstacle => intersects(box, obstacle, gap * .55))) continue;
          const tip = (horizontal ? cy : cx) - box[axis];
          if (tip < gap || tip > box[size] - gap) continue;
          available.push({ ...box, tip });
        }
      }
    }
  }
  return available;
}

export function placeGuestLabels(guests, obstacles, gap = 8) {
  // Lock the most constrained placements first. The same layout is used
  // regardless of the order in which the reservation feed returns guests.
  const entries = guests.map(guest => ({
    ...guest, options: slots(guest, obstacles, gap),
  })).filter(item => item.options.length).sort((a, b) =>
    Number(b.priority) - Number(a.priority) || a.options.length - b.options.length ||
    String(a.id).localeCompare(String(b.id), "en", { numeric: true }));
  const placed = new Map();
  for (const entry of entries) {
    const rect = entry.options.find(rect => {
      for (const other of placed.values()) if (intersects(other, rect, gap * .7)) return false;
      return true;
    });
    if (rect) placed.set(entry.id, rect);
  }
  return placed;
}
