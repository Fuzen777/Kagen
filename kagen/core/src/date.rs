use serde::{Deserialize, Serialize};
use std::fmt;

/// A timezone-free local calendar date (`YYYY-MM-DD`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct LocalDate {
    pub year: i32,
    pub month: u8,
    pub day: u8,
}

impl LocalDate {
    pub fn from_ymd(year: i32, month: u8, day: u8) -> Result<Self, String> {
        if !(1..=12).contains(&month) {
            return Err(format!("Invalid month {month}"));
        }
        let max_day = days_in_month(year, month);
        if day < 1 || day > max_day {
            return Err(format!("Invalid day {day} for {year:04}-{month:02}"));
        }
        Ok(Self { year, month, day })
    }

    pub fn parse(s: &str) -> Result<Self, String> {
        let mut parts = s.trim().split('-');
        let y = parts
            .next()
            .ok_or_else(|| format!("Invalid date '{s}'"))?
            .parse::<i32>()
            .map_err(|_| format!("Invalid year in '{s}'"))?;
        let m = parts
            .next()
            .ok_or_else(|| format!("Invalid date '{s}'"))?
            .parse::<u8>()
            .map_err(|_| format!("Invalid month in '{s}'"))?;
        let d = parts
            .next()
            .ok_or_else(|| format!("Invalid date '{s}'"))?
            .parse::<u8>()
            .map_err(|_| format!("Invalid day in '{s}'"))?;
        if parts.next().is_some() {
            return Err(format!("Invalid date '{s}'"));
        }
        Self::from_ymd(y, m, d)
    }

    pub fn format_iso(self) -> String {
        format!("{:04}-{:02}-{:02}", self.year, self.month, self.day)
    }

    pub fn format_short(self) -> String {
        const MONTHS: [&str; 12] = [
            "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
        ];
        format!("{} {}", MONTHS[(self.month - 1) as usize], self.day)
    }

    /// Adds `months` while clamping day-of-month to the target month's length
    /// (e.g., `2026-01-31 + 1 month -> 2026-02-28`, `2024-01-31 + 1 month -> 2024-02-29`).
    pub fn add_months_clamped(self, months: i32) -> Self {
        let total = (self.year * 12 + (self.month as i32 - 1)) + months;
        let new_year = total.div_euclid(12);
        let new_month = (total.rem_euclid(12) + 1) as u8;
        let max_day = days_in_month(new_year, new_month);
        Self {
            year: new_year,
            month: new_month,
            day: self.day.min(max_day),
        }
    }

    pub fn add_days(self, delta: i64) -> Self {
        from_days_since_epoch(self.to_days_since_epoch() + delta)
    }

    pub fn prev_day(self) -> Self {
        self.add_days(-1)
    }

    pub fn next_day(self) -> Self {
        self.add_days(1)
    }

    pub fn days_until(self, other: Self) -> i64 {
        other.to_days_since_epoch() - self.to_days_since_epoch()
    }

    /// Converts to days since 1970-01-01 using Howard Hinnant's civil-from-days algorithm.
    pub fn to_days_since_epoch(self) -> i64 {
        let y = self.year as i64 - i64::from(self.month <= 2);
        let era = if y >= 0 { y } else { y - 399 } / 400;
        let yoe = (y - era * 400) as u64;
        let m = self.month as u64;
        let d = self.day as u64;
        let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        era * 146_097 + doe as i64 - 719_468
    }
}

impl fmt::Display for LocalDate {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.format_iso())
    }
}

pub fn from_days_since_epoch(days: i64) -> LocalDate {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    LocalDate {
        year: (y + i64::from(m <= 2)) as i32,
        month: m as u8,
        day: d as u8,
    }
}

pub fn is_leap_year(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}

pub fn days_in_month(year: i32, month: u8) -> u8 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap_year(year) {
                29
            } else {
                28
            }
        }
        _ => 30,
    }
}

/// Returns the clamped calendar date for `(year, month, target_day)`.
pub fn clamped_date(year: i32, month: u8, target_day: u8) -> LocalDate {
    let max_day = days_in_month(year, month);
    LocalDate {
        year,
        month,
        day: target_day.clamp(1, max_day),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_month_end_and_leap_years() {
        let jan31 = LocalDate::parse("2026-01-31").unwrap();
        assert_eq!(jan31.add_months_clamped(1).format_iso(), "2026-02-28");
        assert_eq!(jan31.add_months_clamped(2).format_iso(), "2026-03-31");

        let leap = LocalDate::parse("2024-01-31").unwrap();
        assert_eq!(leap.add_months_clamped(1).format_iso(), "2024-02-29");
    }

    #[test]
    fn round_trips_epoch_days() {
        for s in [
            "1970-01-01",
            "2000-02-29",
            "2024-12-31",
            "2026-03-05",
            "2026-02-28",
        ] {
            let d = LocalDate::parse(s).unwrap();
            assert_eq!(from_days_since_epoch(d.to_days_since_epoch()), d);
        }
    }

    #[test]
    fn handles_prev_next_day_across_year_boundary() {
        let d = LocalDate::parse("2026-01-01").unwrap();
        assert_eq!(d.prev_day().format_iso(), "2025-12-31");
        assert_eq!(d.prev_day().next_day().format_iso(), "2026-01-01");
    }
}
