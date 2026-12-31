/** Where WhatsApp picks up our payment QR (public/payment-qr.png). */
export function paymentQrUrl(): string {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || 'wacrm.candlecraftacademy.com.np'
  return `https://${host}/payment-qr.png`
}
