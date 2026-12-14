"use client";
import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import {
  UserRound,
  Phone,
  MapPin,
  ArrowRight,
  ShieldCheck,
  LoaderCircle,
  Check,
} from "lucide-react";
import { lead, type Lead } from "../lib/schema";

export default function LeadForm() {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Lead>({ resolver: zodResolver(lead) });
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [wait, setWait] = useState(0);
  const [done, setDone] = useState(false);
  const otp = process.env.NEXT_PUBLIC_REQUIRE_OTP === "true";
  const [receipt, setReceipt] = useState("");
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  async function submit(details: Lead, resend = false) {
    const verify = !!phone && !resend;
    try {
      const response = await fetch("/api/send-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...details, code: verify ? code : undefined }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 429)
          setWait(Number(response.headers.get("retry-after")) || 60);
        toast.error(data.error || "Please try again.");
        return;
      }
      if (!verify && data.sent) {
        setPhone(details.phone);
        setCode("");
        setWait(60);
        toast.success("Code sent on WhatsApp");
      } else if ((verify || !otp) && data.success) {
        setReceipt(
          !data.welcomeSent
            ? "WhatsApp message failed."
            : data.delivery === "delivered"
              ? "WhatsApp message delivered."
              : "WhatsApp message sent. Delivery is unconfirmed.",
        );
        reset();
        setPhone("");
        setCode("");
        setWait(0);
        setDone(true);
        toast.success("Lead Submitted Successfully");
      } else throw Error();
    } catch {
      toast.error(
        "Unable to confirm submission. Check your connection and try again.",
      );
    }
  }
  return (
    <section className="relative w-full max-w-[478px] rounded-2xl bg-white p-6 shadow-2xl shadow-teal-950/15 sm:p-10">
      {done ? (
        <div role="status" className="py-10 text-center">
          <Check
            className="pop mx-auto mb-6 rounded-full bg-emerald-600 p-4 text-white"
            size={68}
          />
          <h1>Lead Submitted Successfully</h1>
          <p className="mt-3 text-sm text-slate-600">{receipt}</p>
          <button className="action mt-8" onClick={() => setDone(false)}>
            Submit another enquiry
          </button>
        </div>
      ) : (
        <form noValidate onSubmit={handleSubmit((d) => submit(d))}>
          <svg
            aria-hidden="true"
            className="absolute right-3 top-4 w-[26%] sm:right-6"
            viewBox="0 0 120 85"
            fill="none"
          >
            <path
              d="M4 65C35 91 66 46 44 43C22 40 49 89 86 37"
              stroke="#63bbae"
              strokeWidth="1.8"
              strokeDasharray="4 5"
              strokeLinecap="round"
            />
            <path d="M50 21L112 6L94 58L78 38L70 52L69 32Z" fill="#68d9be" />
            <path d="M69 32L112 6L76 36L70 52Z" fill="#08776e" />
            <path d="M76 36L112 6L94 58Z" fill="#0aaa90" />
          </svg>
          <div className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[.16em] text-teal-700">
            <span className="h-0.5 w-5 bg-teal-600" />
            {process.env.NEXT_PUBLIC_APP_NAME || "Lead Form"}
          </div>
          <h1>{phone ? "Verify number" : "Get in touch"}</h1>
          <p className="mb-7 mt-2 text-sm leading-6 text-slate-500">
            {phone
              ? "Enter the 6-digit WhatsApp code sent to +91 " +
                phone +
                ". It expires in 10 minutes."
              : "Submit your details to receive a welcome message on WhatsApp."}
          </p>
          <fieldset disabled={isSubmitting} className="space-y-5">
            <div hidden={!!phone} className="space-y-5">
              {(["name", "phone", "address"] as const).map((key, i) => {
                const Icon = [UserRound, Phone, MapPin][i];
                const props = {
                  ...register(key),
                  id: key,
                  required: true,
                  placeholder: " ",
                  "aria-invalid": !!errors[key],
                  "aria-describedby": key + "-error",
                  autoComplete: ["name", "tel-national", "street-address"][i],
                };
                return (
                  <div key={key}>
                    <div className="field">
                      <Icon
                        size={19}
                        aria-hidden
                        className="absolute left-4 top-[19px] text-slate-400"
                      />
                      {key === "phone" && (
                        <span className="absolute left-11 top-[17px] border-r pr-3 text-sm font-semibold text-slate-700">
                          +91
                        </span>
                      )}
                      {key === "address" ? (
                        <textarea {...props} maxLength={400} rows={3} />
                      ) : key === "phone" ? (
                        <input
                          {...props}
                          type="tel"
                          inputMode="numeric"
                          onInput={(e) => {
                            const t = e.currentTarget;
                            t.value = t.value
                              .replace(/\D/g, "")
                              .replace(/^91(?=\d{10}$)/, "")
                              .slice(0, 10);
                          }}
                        />
                      ) : (
                        <input {...props} maxLength={80} />
                      )}
                      <label htmlFor={key}>
                        {["Full name", "Phone number", "Address"][i]}
                      </label>
                    </div>
                    <span
                      id={key + "-error"}
                      role="alert"
                      className="text-xs font-semibold text-red-600"
                    >
                      {errors[key]?.message}
                    </span>
                  </div>
                );
              })}
            </div>
            {phone && (
              <div>
                <input
                  autoFocus
                  aria-label="Verification code"
                  className="w-full rounded-xl border p-4 text-center text-xl tracking-[.4em]"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) =>
                    setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                />
                <div className="mt-4 flex justify-between text-sm font-bold text-teal-700">
                  <button
                    type="button"
                    onClick={() => {
                      setPhone("");
                      setCode("");
                    }}
                  >
                    Edit details
                  </button>
                  <button
                    type="button"
                    disabled={wait > 0}
                    onClick={handleSubmit((d) => submit(d, true))}
                  >
                    Resend code {wait > 0 && "(" + wait + "s)"}
                  </button>
                </div>
              </div>
            )}
            <button
              className="action"
              disabled={isSubmitting || (!!phone && code.length !== 6)}
            >
              {isSubmitting ? (
                <>
                  <LoaderCircle className="animate-spin" />
                  Sending…
                </>
              ) : (
                <>
                  {phone
                    ? "Verify & submit"
                    : otp
                      ? "Send WhatsApp code"
                      : "Submit enquiry"}
                  <ArrowRight size={19} />
                </>
              )}
            </button>
          </fieldset>
          <div className="mt-5 flex items-center justify-center gap-2 text-xs font-medium text-slate-500">
            <ShieldCheck size={16} className="text-teal-600" />
            We’ll only use your details for this enquiry.
          </div>
        </form>
      )}
    </section>
  );
}
