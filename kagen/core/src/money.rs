/// Every stored amount counts thousandths of its currency's unit, whatever the currency: 12.50 € is `12_500`.
/// Dinar-style currencies need all three decimals, and switching currency never loses one.
pub const MINOR_PER_UNIT: i64 = 1_000;

/// ISO 4217 currencies without decimals. `currencies.ts` has the same lists, and a test there compares them.
const NO_DECIMALS: [&str; 16] = [
    "BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND", "VUV",
    "XAF", "XOF", "XPF",
];
/// ISO 4217 currencies with three decimals.
const THREE_DECIMALS: [&str; 7] = ["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"];

/// How many decimals `currency` uses.
pub fn currency_decimals(currency: &str) -> u32 {
    let code = currency.trim().to_uppercase();
    if NO_DECIMALS.contains(&code.as_str()) {
        0
    } else if THREE_DECIMALS.contains(&code.as_str()) {
        3
    } else {
        2
    }
}

/// Splits an amount into whole units and decimals, rounded half up to what is shown. The sign is left out.
pub fn rounded_parts(amount_minor: i64, decimals: u32) -> (u64, u64) {
    let steps_per_unit = 10u64.pow(decimals.min(3));
    let minor_per_step = MINOR_PER_UNIT as u64 / steps_per_unit;
    let steps = (amount_minor.unsigned_abs() + minor_per_step / 2) / minor_per_step;
    (steps / steps_per_unit, steps % steps_per_unit)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_the_decimals_of_each_kind_of_currency() {
        assert_eq!(currency_decimals("EUR"), 2);
        assert_eq!(currency_decimals(" jpy "), 0);
        assert_eq!(currency_decimals("KWD"), 3);
        // Shown without decimals by some systems, but ISO 4217 gives the forint two.
        assert_eq!(currency_decimals("HUF"), 2);
        assert_eq!(currency_decimals("unknown"), 2);
    }

    #[test]
    fn rounds_to_what_the_currency_shows() {
        assert_eq!(rounded_parts(12_500, 2), (12, 50));
        assert_eq!(rounded_parts(12_500, 0), (13, 0));
        assert_eq!(rounded_parts(12_499, 0), (12, 0));
        assert_eq!(rounded_parts(-1_234, 3), (1, 234));
        assert_eq!(rounded_parts(1_999, 2), (2, 0));
    }
}
