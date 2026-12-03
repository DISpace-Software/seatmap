import React from "react";

// One shared lockup keeps entry, desktop navigation and mobile branding consistent.
// The mark is decorative because the adjacent wordmark supplies its accessible name.
export function Brand() {
  return <span className="ekipo-brand"><img src={`${import.meta.env.BASE_URL}ekipo/mark-animated.svg`} width="40" height="40" alt="" /><span className="ekipo-wordmark">EKIPO</span></span>;
}
