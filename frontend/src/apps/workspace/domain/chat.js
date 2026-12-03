import { requireValue } from './shared/rules.js';

// Channels belong to the enclosing restaurant snapshot. Explicit membership is
// checked on every command, including reactions and threads, not just in the UI.
export function defaultChannels(state) {
  return ['Общий', 'Кухня', 'Бар', 'Зал'].map((name, i) => ({
    id: `channel-${i}`, name, system: true,
    members: state.people.filter(p => i === 0 || p.department === name || p.role === 'Управляющий').map(p => p.name),
  }));
}
export const channelsFor = (state, actor) => (state.chatChannels || defaultChannels(state)).filter(c => c.members.includes(actor.name));
export function chat(type, { s, p, actor, now, id, manage }) {
  s.chatChannels ||= defaultChannels(s);
  s.chatMessages ||= [];
  if (type === 'chat.channel') {
    manage();
    const name = p.name?.trim();
    requireValue(name && name.length <= 60, 'Название группы: от 1 до 60 символов');
    requireValue(!s.chatChannels.some(c => c.name.toLowerCase() === name.toLowerCase()), 'Группа уже существует');
    requireValue(Array.isArray(p.members) && p.members.every(n => s.people.some(x => x.name === n)), 'Выберите сотрудников');
    s.chatChannels.push({ id: id(), name, members: [...new Set([actor.name, ...p.members])] });
    return 'Группа создана';
  }
  const channel = s.chatChannels.find(c => c.id === p.channel);
  requireValue(channel?.members.includes(actor.name), 'Нет доступа к группе');
  const message = s.chatMessages.find(m => m.id === p.id && m.channel === channel.id);
  if (type === 'chat.send') {
    const text = p.text?.trim() || '';
    requireValue(text.length <= 4000 && (text || p.link || p.voice), 'Введите сообщение (до 4000 символов)');
    if (p.voice) requireValue(typeof p.voice.data === 'string' && /^data:audio\/(webm|mp4|ogg)(;codecs=[a-z0-9.-]+)?;base64,[A-Za-z0-9+/]+=*$/.test(p.voice.data) && p.voice.data.length <= 1000100 && Number.isFinite(p.voice.seconds) && p.voice.seconds > 0 && p.voice.seconds <= 60, 'Некорректная голосовая запись');
    if (p.parent) requireValue(s.chatMessages.some(m => m.id === p.parent && m.channel === channel.id && !m.parent), 'Обсуждение не найдено');
    if (p.link) {
      const collection = { task: s.tasks, shift: s.schedule || [], document: s.documents }[p.link.type];
      requireValue(collection?.some(x => x.id === p.link.id), 'Объект не найден');
      // A linked task must be accessible to every recipient; never expose an
      // employee's private task to a broader channel through a preview.
      if (p.link.type === 'task') {
        const task = s.tasks.find(t => t.id === p.link.id);
        requireValue(channel.members.every(n => n === task.owner || s.people.some(x => x.name === n && x.role === 'Управляющий')), 'Задача доступна не всем участникам. Создайте отдельную группу');
      }
    }
    s.chatMessages.push({ id: id(), channel: channel.id, author: actor.name, text, at: now, parent: p.parent || null, link: p.link || null, voice: p.voice ? {data:p.voice.data,seconds:p.voice.seconds} : null, reactions: [], pinned: false });
    return 'Сообщение отправлено';
  }
  requireValue(message, 'Сообщение не найдено');
  if (type === 'chat.delete') {
    requireValue(message.author === actor.name || actor.role === 'manager', 'Можно удалить только своё сообщение');
    // Keep the identity so replies remain attached; remove content and audio.
    message.text = ''; message.link = null; message.voice = null;
    message.reactions = []; message.pinned = false; message.deleted = now;
    return 'Сообщение удалено';
  }
  requireValue(!message.deleted, 'Сообщение удалено');
  if (type === 'chat.react') {
    const index = message.reactions.indexOf(actor.name);
    if (index < 0) message.reactions.push(actor.name); else message.reactions.splice(index, 1);
  } else if (type === 'chat.pin') { manage(); message.pinned = !message.pinned; }
  else if (type === 'chat.edit') {
    requireValue(message.author === actor.name, 'Можно изменить только своё сообщение');
    requireValue(p.text?.trim() && p.text.length <= 4000, 'Введите сообщение (до 4000 символов)');
    message.text = p.text.trim(); message.edited = now;
  }
  return 'Сообщение обновлено';
}
