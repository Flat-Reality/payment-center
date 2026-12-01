// Business payout availability, not an automated legal sanctions classification.
export const isoCodes =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(
    " ",
  );
const names = new Intl.DisplayNames(["en"], { type: "region" });
export const countries = isoCodes
  .map((code) => ({ code, name: names.of(code) || code }))
  .sort((a, b) => a.name.localeCompare(b.name));
export const payoutCodes =
  "AD AE AL AT AU BA BE BG BH BR CA CH CL CR CY CZ DE DK DO EE ES FI FO FR GB GE GF GG GI GP GR GT HK HR HU ID IE IL IM IN IS IT JE JO JP KR KW KZ LB LC LI LT LU LV MA MC MD ME MK MQ MT MU MX MY NC NL NO NZ OM PF PH PK PL PM PT QA RE RO RS SA SE SG SI SK SM TH TN TR TW UA US UY VA VN ZA".split(
    " ",
  );
export const ibanCodes =
  "AD AE AL AT AZ BA BE BG BH BR CH CR CY CZ DE DK DO EE EG ES FI FO FR GB GE GI GL GR GT HR HU IE IL IS IT JO KW KZ LB LC LI LT LU LV MC MD ME MK MR MT MU NL NO PK PL PS PT QA RO RS SA SC SE SI SK SM ST SV TL TN TR UA VA VG".split(
    " ",
  );
export const privacyPolicyUrl = "https://flatreality.eu/privacy/";
export const nationalIdTypes = {
  dni_nie: "DNI / NIE (Spain)",
  national_id: "National identity card",
  passport: "Passport",
  temporary_foreign_id: "Temporary foreign ID (Spain)",
};

export function paymentMethodFor(country: string): "iban" | "swift" {
  return ibanCodes.includes(country) ? "iban" : "swift";
}
export function validIban(input: string) {
  const s = input.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  let rem = 0;
  for (const c of s.slice(4) + s.slice(0, 4)) {
    for (const d of /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c)
      rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}
export function validRouting(s: string) {
  if (!/^\d{9}$/.test(s) || Number(s) === 0) return false;
  const n = s.split("").map(Number);
  return (
    (3 * (n[0] + n[3] + n[6]) + 7 * (n[1] + n[4] + n[7]) + n[2] + n[5] + n[8]) %
      10 ===
    0
  );
}
export function validatePaymentDetails(
  d: Record<string, unknown>,
  upwork = false,
): string {
  const s = (k: string) => String(d[k] || "").trim();
  if (!s("legalName") || s("legalName").length > 180)
    return "Enter your full legal name.";
  if (!isoCodes.includes(s("country")))
    return "Select your country of residence.";
  if (upwork)
    return s("method") === "upwork"
      ? ""
      : "Payments are managed through Upwork.";
  if (
    !payoutCodes.includes(s("country")) ||
    ["RU", "BY"].includes(s("country"))
  )
    return "This payout country is not supported.";
  if (s("method") !== paymentMethodFor(s("country")))
    return "Use the payment method for your selected country.";
  if (!s("accountHolder")) return "Enter the account holder name.";
  if (
    s("method") === "iban" &&
    (!validIban(s("iban")) ||
      s("iban").slice(0, 2).toUpperCase() !== s("country"))
  )
    return "Enter a valid IBAN for the selected bank country.";
  if (
    s("method") === "swift" &&
    (!/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(s("swift").toUpperCase()) ||
      !s("accountNumber") ||
      !s("bankName"))
  )
    return "Enter bank name, account number and valid SWIFT/BIC.";
  return "";
}
export function validateSupplier(
  d: Record<string, unknown>,
  upwork = false,
): string {
  const paymentError = validatePaymentDetails(d, upwork);
  if (paymentError) return paymentError;
  const value = (key: string) =>
    typeof d[key] === "string" ? d[key].trim() : "";
  if (d.supplierType !== "individual") return "Select Individual.";
  if (!isoCodes.includes(value("citizenship")))
    return "Select your citizenship.";
  if (
    !Object.prototype.hasOwnProperty.call(
      nationalIdTypes,
      value("nationalIdType"),
    )
  )
    return "Select your national ID type.";
  if (!value("nationalIdNumber")) return "Enter your national ID number.";
  if (!value("taxId")) return "Enter your tax identification number (TIN).";
  const phone = value("contactPhone");
  if (
    !/^\+?[\d ().-]+$/.test(phone) ||
    !/^\d{7,15}$/.test(phone.replace(/\D/g, ""))
  )
    return "Enter a valid contact phone number.";
  if (!value("residentialAddress")) return "Enter your residential address.";
  if (d.confirmed !== true) return "Confirm that your details are accurate.";
  if (d.privacyAccepted !== true)
    return "Agree to the Privacy Policy to continue.";
  return "";
}
export function safeUrl(s: string) {
  try {
    return new URL(s).protocol === "https:";
  } catch {
    return false;
  }
}
export function percentage(n: number) {
  return `${Number(n).toLocaleString("en", { maximumFractionDigits: 4 })}%`;
}
