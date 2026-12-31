import { useRef, useState, type ReactNode } from "react";
import { Button, ComboBox, NumberStepper, WizardStepper } from "@fuzen/ui/react";
import { Check, Cloud, Upload } from "lucide-react";
import { currencyOptions } from "../currencies.ts";
import {
  CURRENCY_FORMAT_OPTIONS,
  NUMBER_FORMAT_OPTIONS,
  fmtMoney,
  readAmountField,
  resolveCurrencySymbol,
  setActiveMoneyFormat,
  todayIso,
} from "../format.ts";
import { CategoryIcon } from "../icons.tsx";
import {
  FIRST_TICKED,
  SETUP_CATEGORIES,
  categoriesInUse,
  offeredCategories,
  previewPeriod,
} from "../setupHelpers.ts";
import type { CurrencyFormat, KagenData, NumberFormat, SetupChoices } from "../types.ts";
import { AmountInput } from "./AmountInput.tsx";

type StepId = "welcome" | "currency" | "period" | "balance" | "categories";

const WRONG_AMOUNT = "Enter a valid amount, or skip this step.";

const STEPS: readonly { id: StepId; label: string }[] = [
  { id: "welcome", label: "Welcome" },
  { id: "currency", label: "Currency" },
  { id: "period", label: "Period" },
  { id: "balance", label: "Balance" },
  { id: "categories", label: "Categories" },
];

interface Props {
  data: KagenData;
  appIcon: string;
  /** False when it is opened again from Settings, where it adds to the budget and never takes anything away. */
  firstLaunch: boolean;
  /** The starting balance the budget has now, for the same case. */
  currentBalanceMinor: number;
  drive: { connected: boolean; busy: boolean; failed: boolean };
  onConnectDrive: () => void;
  onImport: (json: string) => Promise<void>;
  onFinish: (choices: SetupChoices) => Promise<void>;
  onCancel: () => void;
}

/** A row of choices where one is on, in the look of Settings. */
function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string; tooltip: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <span className="block text-xs text-[var(--kg-text-3)]">{label}</span>
      <div
        role="group"
        aria-label={label}
        className="inline-flex flex-wrap gap-0.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-0.5"
      >
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={value === option.id}
            data-tooltip={option.tooltip}
            onClick={() => onChange(option.id)}
            className={`kg-focus h-9 cursor-pointer rounded-md px-3 text-xs font-medium tabular-nums ${
              value === option.id
                ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Guides a new budget through its currency, period, balance and categories. Any step can be skipped. */
export function SetupWizard({
  data,
  appIcon,
  firstLaunch,
  currentBalanceMinor,
  drive,
  onConnectDrive,
  onImport,
  onFinish,
  onCancel,
}: Props) {
  const { settings } = data;
  // Opened again, it has nothing to bring back, so it starts on the first choice.
  const steps = firstLaunch ? STEPS : STEPS.slice(1);
  const [index, setIndex] = useState(0);
  const step = steps[index].id;
  const [skipped, setSkipped] = useState<ReadonlySet<StepId>>(new Set());
  const [currency, setCurrency] = useState(settings.currency);
  const [currencyFormat, setCurrencyFormat] = useState<CurrencyFormat>(
    settings.currencyFormat ?? "symbol_before",
  );
  const [numberFormat, setNumberFormat] = useState<NumberFormat>(
    settings.numberFormat ?? "comma_dot",
  );
  const [startDay, setStartDay] = useState(settings.defaultStartDay);
  const [balance, setBalance] = useState("");
  const inUse = firstLaunch ? [] : categoriesInUse(data.categories);
  const offered = firstLaunch ? SETUP_CATEGORIES : offeredCategories(data.categories);
  const firstTicked = firstLaunch ? FIRST_TICKED : inUse;
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set(firstTicked));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  // The amounts shown and typed here already follow the currency picked in the first step.
  setActiveMoneyFormat({ currency, currencyFormat, numberFormat });

  const period = previewPeriod(todayIso(), startDay);
  const isLast = index === steps.length - 1;

  const typedBalance = readAmountField(balance, null);
  const balanceIsWrong = balance.trim() !== "" && !typedBalance.ok;

  /** A skipped step goes back to what it was, so what follows never shows a choice that won't be saved. */
  const reset = (id: StepId) => {
    if (id === "currency") {
      setCurrency(settings.currency);
      setCurrencyFormat(settings.currencyFormat ?? "symbol_before");
      setNumberFormat(settings.numberFormat ?? "comma_dot");
    } else if (id === "period") setStartDay(settings.defaultStartDay);
    else if (id === "balance") setBalance("");
    else if (id === "categories") setTicked(new Set(firstTicked));
  };

  const finish = async (left: ReadonlySet<StepId>) => {
    if (!left.has("balance") && balanceIsWrong) {
      setIndex(steps.findIndex((item) => item.id === "balance"));
      setError(WRONG_AMOUNT);
      return;
    }
    setSaving(true);
    try {
      await onFinish({
        ...(left.has("currency") ? {} : { currency, currencyFormat, numberFormat }),
        ...(left.has("period") ? {} : { startDay }),
        ...(left.has("balance") || typedBalance.minor === null
          ? {}
          : { startingBalanceMinor: typedBalance.minor }),
        ...(left.has("categories")
          ? {}
          : { categories: offered.filter((category) => ticked.has(category.id)) }),
      });
    } catch (err) {
      setError(String(err));
      setSaving(false);
    }
  };

  const move = (skip: boolean) => {
    setError(null);
    if (!skip && step === "balance" && balanceIsWrong) {
      setError(WRONG_AMOUNT);
      return;
    }
    const left = new Set(skipped);
    if (skip) {
      left.add(step);
      reset(step);
    } else left.delete(step);
    setSkipped(left);
    if (isLast) void finish(left);
    else setIndex(index + 1);
  };

  const page = (title: string, text: ReactNode, children: ReactNode, above?: ReactNode) => (
    <div className="space-y-5 text-center">
      {above}
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--kg-text-1)]">{title}</h1>
        <p className="mx-auto max-w-md text-sm text-[var(--kg-text-2)]">{text}</p>
      </div>
      <div className="flex flex-col items-center gap-4">{children}</div>
    </div>
  );

  const welcomeButton =
    "kg-focus flex w-full max-w-sm cursor-pointer items-center gap-3 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 py-3 text-left text-xs hover:border-[var(--kg-accent)] hover:bg-[var(--kg-control)] disabled:cursor-default disabled:opacity-60";

  const pages: Record<StepId, () => ReactNode> = {
    welcome: () =>
      page(
        "Welcome to Kagen",
        "A few questions set up your budget. You can skip any of them and change everything later in Settings.",
        <>
          <span className="text-xs text-[var(--kg-text-3)]">Already have a budget?</span>
          <button
            type="button"
            disabled={drive.busy || (drive.connected && !drive.failed)}
            onClick={onConnectDrive}
            className={welcomeButton}
          >
            <Cloud
              size={18}
              className={`shrink-0 text-[var(--kg-sig-text)] ${drive.busy ? "animate-pulse" : ""}`}
            />
            <span>
              <span className="block font-medium text-[var(--kg-text-1)]">
                {drive.busy
                  ? "Looking for Your Budget…"
                  : !drive.connected
                    ? "Connect Google Drive"
                    : drive.failed
                      ? "Couldn't Reach Google Drive"
                      : "Google Drive Connected"}
              </span>
              <span className="block text-[var(--kg-text-3)]">
                {drive.busy || !drive.connected
                  ? "Brings back the budget of your other device."
                  : drive.failed
                    ? "Check your connection, then try again."
                    : "There was no budget there yet, so this one will be synced."}
              </span>
            </span>
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} className={welcomeButton}>
            <Upload size={18} className="shrink-0 text-[var(--kg-sig-text)]" />
            <span>
              <span className="block font-medium text-[var(--kg-text-1)]">Import Backup…</span>
              <span className="block text-[var(--kg-text-3)]">Opens a file exported from Kagen.</span>
            </span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void file.text().then(onImport);
            }}
          />
        </>,
        <img src={appIcon} alt="" className="mx-auto h-16 w-16 rounded-2xl" />,
      ),
    currency: () =>
      page(
        "Your Currency",
        "Search by code, symbol or name.",
        <>
          <div className="w-full max-w-64 text-left">
            <ComboBox
              options={currencyOptions(currency)}
              value={currency}
              onChange={setCurrency}
              clearable={false}
              placeholder="Code, Symbol or Name"
              emptyMessage="No matching currency"
              ariaLabel="Currency"
            />
          </div>
          <p className="text-2xl font-semibold tabular-nums text-[var(--kg-sig-text)]">
            {fmtMoney(1_234_560, currency, false, { currencyFormat, numberFormat })}
          </p>
          <Choices
            label="Symbol Placement"
            options={CURRENCY_FORMAT_OPTIONS.map((option) => ({
              ...option,
              label: option.label(resolveCurrencySymbol(currency)),
            }))}
            value={currencyFormat}
            onChange={setCurrencyFormat}
          />
          <Choices
            label="Number Separators"
            options={NUMBER_FORMAT_OPTIONS}
            value={numberFormat}
            onChange={setNumberFormat}
          />
        </>,
      ),
    period: () =>
      page(
        "When Does Your Month Start?",
        "Usually the day you are paid. Kagen budgets from that day to the day before the next one.",
        <>
          <NumberStepper
            value={startDay}
            min={1}
            max={28}
            ariaLabel="Period Start Day"
            onChange={setStartDay}
          />
          <p className="text-xs text-[var(--kg-text-2)]">
            Your current period: <strong className="text-[var(--kg-text-1)]">{period.label}</strong>
          </p>
        </>,
      ),
    balance: () =>
      page(
        "Your Starting Balance",
        firstLaunch
          ? `What was in your account on ${period.startLabel}, when this period started. If you don't know, enter today's balance and only add what comes next.`
          : `What was in your account on ${period.startLabel}. Leave it empty to keep what your budget has now (${fmtMoney(currentBalanceMinor, currency)}).`,
        <AmountInput
          value={balance}
          onChange={(next) => {
            setError(null);
            setBalance(next);
          }}
          currency={currency}
          allowNegative
          autoFocus
          ariaLabel={`Starting Balance (${currency})`}
          className="h-11 w-48 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-center text-lg tabular-nums text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
        />,
      ),
    categories: () =>
      page(
        "Pick Your Categories",
        firstLaunch
          ? "Income, Savings and Other are always there. You can add your own later."
          : "The ones your budget uses stay. Archive them in Settings if you no longer need them.",
        <>
          <span className="text-xs tabular-nums text-[var(--kg-text-3)]">
            {offered.filter((category) => ticked.has(category.id)).length} selected
          </span>
          <div role="group" aria-label="Categories" className="flex max-w-lg flex-wrap justify-center gap-2">
            {offered.map((category) => {
              const on = ticked.has(category.id);
              return (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={on}
                  disabled={inUse.includes(category.id)}
                  onClick={() =>
                    setTicked((previous) => {
                      const next = new Set(previous);
                      if (!next.delete(category.id)) next.add(category.id);
                      return next;
                    })
                  }
                  className={`kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-xs font-medium disabled:cursor-default ${
                    on
                      ? "border-[var(--kg-sig-fill)] bg-[var(--kg-sig-soft)] text-[var(--kg-sig-text)]"
                      : "border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
                  }`}
                >
                  {on ? <Check size={14} /> : <CategoryIcon name={category.icon} size={14} />}
                  <span>{category.name}</span>
                </button>
              );
            })}
          </div>
        </>,
      ),
  };

  return (
    <main className="kg-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-2xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
        <WizardStepper
          steps={steps}
          activeIndex={index}
          pace="onboarding"
          onStepSelect={(next) => {
            setError(null);
            setIndex(next);
          }}
          aria-label="Setup Steps"
        >
          <div className="pt-6 sm:pt-10">{pages[step]()}</div>
        </WizardStepper>
      </div>
      <footer className="kg-safe-bottom sticky bottom-0 border-t border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 pt-3">
        <div className="mx-auto max-w-2xl">
          {error && (
            <p role="alert" className="pb-2 text-xs text-[var(--kg-red)]">
              {error}
            </p>
          )}
          <div className="flex items-center gap-2 pb-1">
            {step === "welcome" ? (
              <Button
                variant="ghost"
                disabled={saving}
                onClick={() => void finish(new Set(STEPS.map((item) => item.id)))}
              >
                Skip Setup
              </Button>
            ) : (
              <Button variant="ghost" disabled={saving} onClick={() => move(true)}>
                Skip
              </Button>
            )}
            {!firstLaunch && (
              <Button variant="ghost" disabled={saving} onClick={onCancel}>
                Cancel
              </Button>
            )}
            <span className="flex-1" />
            {index > 0 && (
              <Button variant="secondary" disabled={saving} onClick={() => {
                setError(null);
                setIndex(index - 1);
              }}>
                Back
              </Button>
            )}
            <Button variant="primary" loading={saving} onClick={() => move(false)}>
              {step === "welcome" ? "Get Started" : isLast ? "Finish" : "Next"}
            </Button>
          </div>
        </div>
      </footer>
    </main>
  );
}
