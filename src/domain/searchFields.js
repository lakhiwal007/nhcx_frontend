export const SEARCH_FIELD_OPTIONS = [
  { value: "any", label: "Any field" },
  { value: "name", label: "Name" },
  { value: "mobile", label: "Mobile" },
  { value: "member_id", label: "Member ID" },
  { value: "abha", label: "ABHA" },
];

export const SEARCH_FIELD_PLACEHOLDERS = {
  name: "Enter the patient's name",
  mobile: "Enter a 10-digit mobile",
  member_id: "Enter the member or PMJAY ID",
  abha: "Enter the ABHA number or address",
};

export const normalizeMobile = (value) => value.replace(/[\s-]/g, "").replace(/^(\+91|0)(?=\d{10}$)/, "");
