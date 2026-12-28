export const prices = { sourdough: 249, focaccia: 199, croissant: 90 };

export const label = (name, currency = '₹') => `${currency}${prices[name]}`;
