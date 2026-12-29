/** The one place a price is worked out. The server charges this and the app shows this. */
export const CURRENCY = "QAR";
export const SERVICE_FEE = 25;

type Fees = { consultationFee: number; videoConsultationFee: number | null };

export function priceVisit(doctor: Fees, type: "clinic" | "video") {
  const consultationFee = type === "video" && doctor.videoConsultationFee ? doctor.videoConsultationFee : doctor.consultationFee;
  return { consultationFee, serviceFee: SERVICE_FEE, totalAmount: consultationFee + SERVICE_FEE };
}
