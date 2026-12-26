export const ALL_FACILITIES_MODE_KEY = "nhcx_all_facilities_mode";
export const PROVIDER_ID_KEY = "nhcx_default_provider_id";
export const FACILITY_NAME_KEY = "nhcx_default_facility_name";

const KEYS = [PROVIDER_ID_KEY, FACILITY_NAME_KEY, ALL_FACILITIES_MODE_KEY];
const PINNED = "nhcx_facility_pinned";

const pinToTab = () => {
  if (sessionStorage.getItem(PINNED)) return;
  KEYS.forEach((key) => {
    const last = localStorage.getItem(key);
    if (last != null) sessionStorage.setItem(key, last);
  });
  sessionStorage.setItem(PINNED, "1");
};

export const readFacility = (key) => {
  try {
    pinToTab();
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};

export const writeFacility = (key, value) => {
  try {
    pinToTab();
    [sessionStorage, localStorage].forEach((store) => (value == null ? store.removeItem(key) : store.setItem(key, value)));
  } catch {
    return;
  }
};
