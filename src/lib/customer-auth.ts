type AuthClient = {
  post<T>(endpoint: string, body: unknown): Promise<T>;
};

type Registration = { name: string; email: string; password: string };

export class AccountCreatedLoginError extends Error {
  constructor() {
    super("The account was created, but automatic login did not complete");
    this.name = "AccountCreatedLoginError";
  }
}

export async function startCustomerRegistration(client: AuthClient, input: Registration): Promise<void> {
  const started = await client.post<{ status: string }>("/v1/users", {
    ...input,
    role: "customer",
  });

  if (started?.status !== "verification_required") throw new Error("Registration unavailable");
}

export async function confirmCustomerRegistrationAndLogin(client: AuthClient, input: Registration, code: string): Promise<string | null> {
  const created = await client.post<{ status: string; role?: string }>("/v1/users/confirm", {
    email: input.email, code,
  });

  if (created?.status === "already_registered") return null;

  if (created?.status !== "active" || created?.role !== "customer") throw new AccountCreatedLoginError();

  try {
    const result = await client.post<{ token: string; user?: { role?: string } }>("/v1/auth/login", {
      email: input.email,
      password: input.password,
    });
    if (typeof result?.token !== "string" || !result.token || result.user?.role !== "customer") {
      throw new Error("Invalid login response");
    }
    return result.token;
  } catch {
    throw new AccountCreatedLoginError();
  }
}
