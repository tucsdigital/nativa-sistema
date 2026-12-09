import { redirect } from "next/navigation";

export default function LegacyCyberMondayPage({ params }) {
  redirect(`/${params.lang}/promotions`);
}
