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

export async function registerCustomerAndLogin(client: AuthClient, input: Registration): Promise<string> {
  const created = await client.post<{ role: string }>("/v1/users", {
    ...input,
    role: "customer",
  });

  if (created?.role !== "customer") throw new AccountCreatedLoginError();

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
