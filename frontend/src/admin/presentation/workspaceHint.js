import { adminLocalText } from '../../i18n/adminText.js';

const hints = {
  pickup: ['За вкъщи, обед, история','Pickup, lunch, history','Самовывоз, обед, история'],
  liveMap: ['Маси и гости','Tables and guests','Столы и гости'],
  orders: ['Сметки и сервиране','Bills and service','Счета и подача'],
  reservations: ['Списък и чакане','Bookings and waitlist','Брони и ожидание'],
  reports: ['Посещения и сметки','Visits and bills','Визиты и чеки'],
  inventory: ['Наличности и рецепти','Stock and recipes','Остатки и рецепты'],
  menu: ['Ястия и цени','Dishes and prices','Блюда и цены'],
  block: ['Календар и зони','Calendar and zones','Календарь и зоны'],
  events: ['Публикации','Publications','Публикации'],
  feedback: ['Оценки на гости','Guest ratings','Оценки гостей'],
  marketing: ['Кампании и история','Campaigns and history','Рассылки и история'],
  layout: ['Зали и капацитет','Rooms and capacity','Залы и вместимость'],
  customers: ['История и VIP','History and VIP','История и VIP'],
  maintenance: ['Архив и копия','Archive and backups','Архив и копии'],
  admins: ['Роли и достъп','Roles and access','Роли и доступ'],
  dev: ['Настройки на платформата','Platform settings','Настройки платформы']
};
export const workspaceHint = (key, language) => hints[key] ? adminLocalText(language, ...hints[key]) : '';
