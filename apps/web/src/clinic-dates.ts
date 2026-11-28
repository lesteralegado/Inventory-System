const timeZone = "Asia/Manila";
const day = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone });
const instant = new Intl.DateTimeFormat("en-PH", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone,
});
const inputDate = new Intl.DateTimeFormat("sv-SE", { timeZone });
type DateValue = string | number | Date | null;

export function formatClinicDate(value: DateValue) {
  return value == null ? "—" : day.format(new Date(value));
}

export function formatClinicDateTime(value: DateValue) {
  return value == null ? "—" : instant.format(new Date(value));
}

export function clinicDateInput(value: Date = new Date()) {
  return inputDate.format(value);
}
