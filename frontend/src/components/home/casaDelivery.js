export function casaDeliveryLinks(language) {
  // Wolt serves the Plovdiv restaurant in Bulgarian and English.
  const locale = language === "bg" ? "bg" : "en";
  return [
    {
      name: "Wolt",
      tone: "bg-[#00c2e8]",
      href: `https://wolt.com/${locale}/bgr/plovdiv/restaurant/casa-di-fratelli`,
    },
    {
      name: "Glovo",
      tone: "bg-[#ffc244]",
      href: "https://glovoapp.com/en/bg/plovdiv/stores/jorjio-grill-pizza-pdv",
    },
  ];
}
