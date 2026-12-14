import { createContext, useContext, type ReactNode } from "react";

const Session = createContext<string | null>(null);
export function SessionProvider({
  token,
  children,
}: {
  token: string;
  children: ReactNode;
}) {
  return <Session.Provider value={token}>{children}</Session.Provider>;
}
export function useToken(): string {
  const token = useContext(Session);
  if (token === null) throw new Error("Session required");
  return token;
}
