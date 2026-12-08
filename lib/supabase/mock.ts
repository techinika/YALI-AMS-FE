let warned = false;

function warnOnce() {
  if (!warned) {
    warned = true;
    console.warn(
      "[AI Studio] Supabase environment variables are not configured — using offline mock client"
    );
  }
}

function createQueryBuilder(isSingleDefault = false) {
  let singleRow = isSingleDefault;

  const builder: Record<string, unknown> = {
    select: () => builder,
    insert: () => builder,
    update: () => builder,
    upsert: () => builder,
    delete: () => builder,
    eq: () => builder,
    neq: () => builder,
    gt: () => builder,
    gte: () => builder,
    lt: () => builder,
    lte: () => builder,
    like: () => builder,
    ilike: () => builder,
    is: () => builder,
    in: () => builder,
    contains: () => builder,
    containedBy: () => builder,
    or: () => builder,
    not: () => builder,
    filter: () => builder,
    match: () => builder,
    order: () => builder,
    limit: () => builder,
    range: () => builder,
    single: () => {
      singleRow = true;
      return builder;
    },
    maybeSingle: () => {
      singleRow = true;
      return builder;
    },
    then: (
      onFulfilled?: (value: { data: unknown; error: null; count: number }) => unknown,
      onRejected?: (reason: unknown) => unknown
    ) => {
      const result = { data: singleRow ? null : [], error: null, count: 0 };
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };

  return builder;
}

export function createMockSupabaseClient(): any {
  warnOnce();

  const notConfiguredError = {
    message:
      "Supabase environment variables are not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to enable authentication.",
  };

  const mockChannel = {
    on: () => mockChannel,
    subscribe: () => mockChannel,
    unsubscribe: async () => "ok",
  };

  return {
    auth: {
      getUser: async () => ({ data: { user: null }, error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: notConfiguredError,
      }),
      signOut: async () => ({ error: null }),
      resetPasswordForEmail: async () => ({
        data: {},
        error: notConfiguredError,
      }),
      updateUser: async () => ({
        data: { user: null },
        error: notConfiguredError,
      }),
      exchangeCodeForSession: async () => ({
        data: { user: null, session: null },
        error: notConfiguredError,
      }),
    },
    from: () => createQueryBuilder(false),
    rpc: async () => ({ data: [], error: null }),
    functions: {
      invoke: async () => ({
        data: null,
        error: new Error(notConfiguredError.message),
      }),
    },
    channel: () => mockChannel,
    removeChannel: async () => "ok",
  };
}
