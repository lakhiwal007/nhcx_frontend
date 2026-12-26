import { formatDate } from "./format.js";

const pad = (n) => String(n).padStart(2, "0");

export const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const minuteOf = (d) => `${dayOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const dateOf = (day) => new Date(`${day.slice(0, 10)}T00:00`);
export const today = () => dayOf(new Date());
export const showDay = (day) => formatDate(dateOf(day));

export const addDays = (day, n) => {
  const d = dateOf(day);
  d.setDate(d.getDate() + n);
  return dayOf(d);
};

export const monthOf = (day) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
export const daysIn = (month) => new Date(Math.floor(month / 12), (month % 12) + 1, 0).getDate();
export const dayIn = (month, date) => `${Math.floor(month / 12)}-${pad((month % 12) + 1)}-${pad(date)}`;

export const addMonths = (day, n) => {
  const month = monthOf(day) + n;
  return dayIn(month, Math.min(Number(day.slice(8, 10)), daysIn(month)));
};

export const ANY_DATE = { from: "", to: "" };
export const lastDays = (n) => ({ from: addDays(today(), 1 - n), to: today() });
export const lastYear = () => ({ from: addDays(addMonths(today(), -12), 1), to: today() });

export const quickRanges = (required) => {
  const now = today();
  const month = monthOf(now);
  const yearStart = month % 12 < 3 ? month - (month % 12) - 9 : month - (month % 12) + 3;
  const thisMonth = ["This month", { from: dayIn(month, 1), to: now }];
  const lastMonth = ["Last month", { from: dayIn(month - 1, 1), to: dayIn(month - 1, daysIn(month - 1)) }];
  if (required) {
    return [
      ["Last 7 days", lastDays(7)],
      ["Last 30 days", lastDays(30)],
      ["Last 90 days", lastDays(90)],
      thisMonth,
      lastMonth,
      ["This financial year", { from: dayIn(yearStart, 1), to: now }],
      ["Last 12 months", lastYear()],
    ];
  }
  return [
    ["Any date", ANY_DATE],
    ["Today", { from: now, to: now }],
    ["Yesterday", { from: addDays(now, -1), to: addDays(now, -1) }],
    ["Last 7 days", lastDays(7)],
    ["Last 30 days", lastDays(30)],
    thisMonth,
    lastMonth,
  ];
};

export const showRange = ({ from, to }) => {
  const thisYear = [from, to].every((day) => day.slice(0, 4) === today().slice(0, 4));
  const show = (day) => (thisYear ? showDay(day).slice(0, -5) : showDay(day));
  return from === to ? show(from) : `${show(from)} – ${show(to)}`;
};
