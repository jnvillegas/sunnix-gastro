import Link from 'next/link';

export default function MenuLandingPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="mb-3 h-1.5 w-1.5 rounded-full bg-[#D92B2B]" />
      <h1 className="font-display text-3xl font-bold tracking-[0.12em] text-[#F5F2EB]">
        ARGENTO
      </h1>
      <p className="mt-1.5 text-xs tracking-[0.22em] text-[#C89B54] uppercase">
        Parrilla &amp; Restaurante
      </p>
      <p className="mt-4 text-sm text-[#A69F95]">
        Escaneá el código QR de tu mesa para ver la carta digital, hacer tu
        pedido y solicitar la cuenta en tiempo real.
      </p>
      <Link
        href="/m/argento-central-mesa-05"
        className="mt-6 rounded-xl bg-[#C89B54] px-5 py-3 text-sm font-semibold text-[#0B0B0B] transition-colors hover:bg-[#E0B975]"
      >
        Entrar a Mesa 05 (Demo)
      </Link>
    </main>
  );
}
