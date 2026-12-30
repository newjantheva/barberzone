import { Link, NavLink, Navigate, Outlet, useNavigate, useOutletContext } from "react-router";
import { RequestError, api } from "../api";
import { ErrorText, Icon, Loading, Problem, useAction, useLoad } from "../ui";

type Mine = Awaited<ReturnType<typeof api.myShop>> & { reload: () => Promise<void> };
export const useMine = () => useOutletContext<Mine>();

export function BarberLayout() {
  const navigate = useNavigate();
  const { data, error, reload } = useLoad(() => api.myShop({}), "");
  const publish = useAction();
  if (error instanceof RequestError && error.status === 401) return <Navigate to="/barber/log-ind" replace />;
  if (!data) return <div className="narrow">{error ? <Problem error={error} retry={reload} /> : <Loading />}</div>;
  const { shop, services } = data;
  return (
    <div className="wide">
      <div className="barber-head">
        <h1>{shop.name}</h1>
        <button className="quiet" onClick={async () => {
          await api.logOut({});
          await navigate("/");
        }}>Log ud</button>
      </div>
      <nav className="tabs">
        <NavLink to="/barber" end><Icon name="home" />Overblik</NavLink>
        <NavLink to="/barber/kalender"><Icon name="calendar" />Kalender</NavLink>
        <NavLink to="/barber/kunder"><Icon name="user" />Kunder</NavLink>
        <NavLink to="/barber/tal"><Icon name="chart" />Tal</NavLink>
        <NavLink to="/barber/klipninger"><Icon name="scissors" />Klipninger</NavLink>
        <NavLink to="/barber/stole"><Icon name="chair" />Stole</NavLink>
        <NavLink to="/barber/kanaler"><Icon name="link" />Kanaler</NavLink>
        <NavLink to="/barber/shop"><Icon name="shop" />Shop</NavLink>
      </nav>
      {!shop.published && (
        <div className="notice">
          <p>
            <strong>Kunderne kan ikke se din shop endnu.</strong>{" "}
            {services.length ? <>Tjek <Link to="/barber/stole">arbejdstiderne</Link>, og åbn så for booking.</> : <>Start med at <Link to="/barber/klipninger">lægge dine klipninger ind</Link>.</>}
          </p>
          {services.length > 0 && (
            <button className="primary" disabled={publish.busy} onClick={() => void publish.run(async () => {
              await api.setPublished({ published: true });
              await reload();
            })}>Åbn for booking</button>
          )}
          <ErrorText>{publish.error}</ErrorText>
        </div>
      )}
      <Outlet context={{ ...data, reload } satisfies Mine} />
    </div>
  );
}
