import { requireValue } from "../shared/rules.js";

/** Document revisions retain prior content and invalidate acknowledgements.
 * File storage is demo-only; production attachments require a dedicated storage adapter. */
export function documents(type, { s, p, actor, now, id, manage }) {
  let message = "";
  switch (type) {
    case "document.add": {
      manage();
      requireValue(p.name?.trim(), "Укажите название");
      requireValue(p.text?.trim() || p.file, "Добавьте текст или файл");
      requireValue(
        !p.file ||
          /^data:(application\/pdf|image\/(png|jpeg));base64,/.test(p.file),
        "Поддерживаются PDF, PNG и JPEG",
      );
      const existing = p.id ? s.documents.find((x) => x.id === p.id) : null;
      if (p.id) requireValue(existing, "Документ не найден");
      if (existing) {
        existing.history = [
          ...(existing.history || []),
          {
            version: existing.version,
            text: existing.text,
            file: existing.file,
            fileName: existing.fileName,
          },
        ];
        existing.version++;
        existing.text = p.text;
        existing.file = p.file;
        existing.fileName = p.fileName;
        existing.acks = [];
        existing.at = now;
      } else {
        s.documents.unshift({
          ...p,
          id: id(),
          version: 1,
          acks: [],
          at: now,
        });
      }
      message = `Сохранён документ «${p.name}»`;
      break;
    }
    case "document.ack": {
      const d = s.documents.find((x) => x.id === p.id);
      requireValue(d, "Документ не найден");
      if (!d.acks.includes(actor.name)) d.acks.push(actor.name);
      message = `${actor.name}: ознакомление с «${d.name}»`;
      break;
    }
    default:
      throw Error("Неизвестная операция");
  }
  return message;
}
