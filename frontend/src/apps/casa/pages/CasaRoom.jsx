import "./casaRoom.css";

// Pixel rectangles on the two 1122 × 1402 furniture sheets, not room coordinates.
const oak = {
  top: [535, 188, 144, 68], pair: [586, 939, 114, 59],
  chair: [548, 164, 37, 22], gold: [849, 146, 39, 39],
  booth: [890, 131, 61, 110],
};
const wicker = {
  four: [664, 348, 128, 89], six: [125, 346, 174, 90], top: [369, 346, 227, 92], pair: [345, 146, 82, 64], chair: [385, 307, 43, 37],
};

function texture([x, y, w, h]) {
  return {
    backgroundSize: `${112200 / w}% ${140200 / h}%`,
    backgroundPosition: `${100 * x / (1122 - w)}% ${100 * y / (1402 - h)}%`,
  };
}

function Furniture({ table, hall, booth }) {
  const material = hall ? oak : wicker;
  const count = table.seats;
  // A banquette seats the other half. Never draw chairs against its upholstery.
  const sides = booth ? [Math.ceil(count / 2)] : [Math.ceil(count / 2), Math.floor(count / 2)];
  const top = booth ? oak.booth : count <= 2 ? material.pair :
    !hall && count <= 4 ? wicker.four : !hall && count <= 6 ? wicker.six : material.top;
  return <span aria-hidden="true" className={'cr-setting' + (booth ? ' booth' : '')}>
    {sides.map((n, side) => <span className="cr-row" key={side}>
      {Array.from({ length:n }, (_, i) =>
        <i key={i} style={texture(booth ? oak.gold : material.chair)} />)}
    </span>)}
    <span className="cr-top" style={texture(top)} />
  </span>;
}

export default function CasaRoom({ area, tables, available, selectedIds, onSelect, labels }) {
  const hall = area === "indoor";
  const deck = area === "openTerrace";
  const ids = new Set(available.map(t => t.id));
  const zone = hall ? "indoor" : deck ? "open-terrace" : "garden";
  return <div className="cr-wrap">
    <div className="cr-key">
      <span>{labels.suitable} · {available.length}</span>
      <span>{labels.unavailable}</span>
      <span>{labels.picked}</span>
      <small>{labels.capacityHint}</small>
    </div>
    <div className={`reservation-map-surface cr-room ${zone}-map`}>
      <img className="cr-floor" src={`/casa/rooms/${area}.webp`} alt={hall ? [labels.entrance, labels.windows, labels.aquarium].join(" · ") : labels.terraceEntrance}/>
      {tables.map(table => {
        const { id, x, y, seats } = table;
        const booth = hall && x >= 78 && x <= 91 && y >= 7 && y <= 94;
        const selected = selectedIds.includes(id);
        const active = ids.has(id);
        const Tag = active ? "button" : "span";
        const width = booth ? 6.6 : Math.min(hall ? 15 : deck ? 9 : 20, (hall ? 5 : 6) + seats * 1.8);
        const height = hall ? 8.3 : deck ? 17 : 11.6;
        return <Tag key={id}
          {...(active ? { type: "button", "aria-pressed": selected, "aria-label": `${id}, ${seats} ${labels.seats}`, onClick: () => onSelect(table, area) } : { "aria-hidden": true })}
          className={`cr-table ${active ? "reservation-map-table-node" : "unavailable"}`}
          data-selected={selected}
          style={{left:x+'%', top:(area === "garden" ? 6 + y * .88 : y)+'%', width:width+'%', height:height+'%'}}>
          <Furniture table={table} hall={hall} booth={booth}/>
          <b aria-hidden="true">{selected ? <svg className="casa-table-check" width="16" height="16" viewBox="0 0 18 18">
            <path pathLength="1" d="M2 9l4.5 4.5L16 4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg> : <>
            <svg className="cr-person" viewBox="0 0 12 14" fill="currentColor" focusable="false">
              <circle cx="6" cy="3.5" r="3" />
              <path d="M.5 12.5c0-3 2.2-4.8 5.5-4.8s5.5 1.8 5.5 4.8a1 1 0 0 1-1 1H1.5a1 1 0 0 1-1-1Z" />
            </svg>
            {seats}
          </>}</b>
        </Tag>;
      })}
    </div>
  </div>;
}
