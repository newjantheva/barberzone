import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { DEMO_LOGIN } from "../../shared/demoLogin";
import { api, isDemo } from "../api";
import { Field, Form, useTitle } from "../ui";

const newPassword = { type: "password", name: "password", autoComplete: "new-password", required: true, minLength: 10, hint: "Mindst 10 tegn." };

export function LogIn() {
  useTitle("Log ind");
  const navigate = useNavigate();
  return (
    <div className="narrow">
      <h1>Log ind som barber</h1>
      <Form
        submit="Log ind"
        extra={<Link to="/barber/glemt">Glemt adgangskode?</Link>}
        onSubmit={async (v) => {
          await api.logIn({ email: v.email!, password: v.password! });
          await navigate("/barber");
        }}
      >
        <Field label="E-mail" name="email" type="email" autoComplete="username" required defaultValue={isDemo ? DEMO_LOGIN.email : ""} />
        <Field label="Adgangskode" name="password" type="password" autoComplete="current-password" required defaultValue={isDemo ? DEMO_LOGIN.password : ""} />
      </Form>
      <p>Har du ikke en konto? <Link to="/barber/opret">Opret din shop</Link></p>
    </div>
  );
}

export function SignUp() {
  useTitle("Opret din shop");
  const navigate = useNavigate();
  return (
    <div className="narrow">
      <h1>Opret din shop</h1>
      <p>Dine kunder kan først booke, når du har lagt dine klipninger ind og åbnet for booking.</p>
      <Form
        submit="Opret shoppen"
        onSubmit={async (v) => {
          await api.signUp(v as Parameters<typeof api.signUp>[0]);
          await navigate("/barber");
        }}
      >
        <Field label="Dit navn" name="name" autoComplete="name" required maxLength={60} hint="Bliver navnet på den første stol." />
        <Field label="Shoppens navn" name="shopName" autoComplete="organization" required maxLength={80} />
        <Field label="Adresse" name="address" autoComplete="street-address" required maxLength={120} />
        <div className="pair zip">
          <Field label="Postnr." name="zip" inputMode="numeric" autoComplete="postal-code" required maxLength={4} />
          <Field label="By" name="city" autoComplete="address-level2" required maxLength={60} />
        </div>
        <Field label="Telefon" name="phone" type="tel" autoComplete="tel" required hint="Kunderne kan se nummeret." />
        <Field label="E-mail" name="email" type="email" autoComplete="username" required hint="Bruger du til at logge ind. Kunderne ser den ikke." />
        <Field label="Adgangskode" {...newPassword} />
      </Form>
      <p>Har du allerede en konto? <Link to="/barber/log-ind">Log ind</Link></p>
    </div>
  );
}

export function ResetPassword() {
  useTitle("Glemt adgangskode");
  const [sent, setSent] = useState(false);
  return (
    <div className="narrow">
      <h1>Glemt adgangskode</h1>
      {sent ? (
        <p role="status">Hvis e-mailen har en konto, er der et link på vej. Det virker i en time.</p>
      ) : (
        <Form submit="Send link" onSubmit={async (v) => {
          await api.requestReset({ email: v.email! });
          setSent(true);
        }}>
          <Field label="E-mail" name="email" type="email" autoComplete="username" required />
        </Form>
      )}
    </div>
  );
}

export function NewPassword() {
  useTitle("Ny adgangskode");
  const token = useParams().token!;
  const navigate = useNavigate();
  return (
    <div className="narrow">
      <h1>Vælg en ny adgangskode</h1>
      <Form submit="Gem og log ind" onSubmit={async (v) => {
        await api.resetPassword({ token, password: v.password! });
        await navigate("/barber");
      }}>
        <Field label="Ny adgangskode" {...newPassword} />
      </Form>
    </div>
  );
}
