// Illustrative onboarding content; managers replace it with restaurant-approved instructions.
export function trainingSeed() {
  const tracks = [
    [
      "kitchen",
      "Готвач",
      "Cook",
      [
        "Подготовка на работната станция",
        "Работа по рецепта и техкарта",
        "Предаване на смяната",
      ],
      [
        "Prepare your station",
        "Follow a recipe and specification",
        "Hand over your shift",
      ],
    ],
    [
      "service",
      "Сервитьор",
      "Waiter",
      [
        "Подготовка на салона",
        "Посрещане и поръчка",
        "Приключване и обратна връзка",
      ],
      [
        "Prepare the dining room",
        "Welcome guests and take orders",
        "Close and collect feedback",
      ],
    ],
    [
      "bar",
      "Барман",
      "Bartender",
      ["Подготовка на бара", "Рецепти и обслужване", "Затваряне на бара"],
      ["Prepare the bar", "Recipes and service", "Close the bar"],
    ],
    [
      "management",
      "Управител",
      "Manager",
      ["Брифинг и задачи", "Проверка на смяната", "Предаване и отчет"],
      [
        "Briefing and assignments",
        "Review the shift",
        "Handover and reporting",
      ],
    ],
  ];
  return tracks.map(([department, title, titleEn, steps, en]) => ({
    id: "demo-training-" + department,
    title,
    titleEn,
    department,
    description:
      "Примерна програма за въвеждане в работата. Заменете материалите с правилата на ресторанта.",
    descriptionEn:
      "Example onboarding programme. Replace these materials with restaurant procedures.",
    revision: 1,
    steps: steps.map((title, i) => ({
      id: department + "-" + i,
      title,
      titleEn: en[i],
      body: `1. Прегледайте вътрешната инструкция за този етап.
2. Наблюдавайте демонстрация от отговорника.
3. Изпълнете действието под наблюдение и обсъдете въпросите си.`,
      bodyEn: `1. Read the internal instructions for this stage.
2. Observe your supervisor’s demonstration.
3. Practise under supervision and discuss your questions.`,
      url: "",
    })),
  }));
}
