// Optional Supabase Edge Function: Product Hunt GraphQL v2 proxy
// Secret required: PRODUCT_HUNT_TOKEN (set via `supabase secrets set PRODUCT_HUNT_TOKEN=...`)
// Deploy command:  `supabase functions deploy producthunt-search`
// Zero secrets are ever exposed in frontend VITE_* environment variables.

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};

const SEARCH_POSTS_QUERY = `
  query SearchPosts($query: String!, $first: Int!) {
    posts(first: $first, topic: "developer-tools", order: RANKING, postedAfter: "2023-01-01T00:00:00Z") {
      edges {
        node {
          id
          name
          tagline
          description
          url
          website
          votesCount
          commentsCount
          createdAt
          topics(first: 5) {
            edges {
              node {
                name
              }
            }
          }
        }
      }
    }
  }
`;

// deno-lint-ignore no-explicit-any
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  const token = Deno.env.get('PRODUCT_HUNT_TOKEN');
  if (!token) {
    return new Response(
      JSON.stringify({
        status: 'unconfigured',
        message: 'PRODUCT_HUNT_TOKEN is not configured in Supabase Edge Function secrets.',
        items: [],
      }),
      { status: 200, headers: CORS_HEADERS },
    );
  }

  try {
    const body = (await req.json()) as { query?: string; limit?: number };
    const query = (body.query ?? '').trim();
    const limit = Math.min(Math.max(Number(body.limit ?? 8), 1), 15);
    if (!query) {
      return new Response(JSON.stringify({ status: 'ok', items: [] }), {
        status: 200,
        headers: CORS_HEADERS,
      });
    }

    const res = await fetch('https://api.producthunt.com/v2/api/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: SEARCH_POSTS_QUERY,
        variables: { query, first: 20 },
      }),
    });

    if (res.status === 429) {
      return new Response(
        JSON.stringify({ status: 'rate_limited', message: 'Product Hunt rate limit reached.', items: [] }),
        { status: 200, headers: CORS_HEADERS },
      );
    }

    if (!res.ok) {
      return new Response(
        JSON.stringify({ status: 'error', message: `Product Hunt returned HTTP ${res.status}.`, items: [] }),
        { status: 200, headers: CORS_HEADERS },
      );
    }

    const payload = await res.json();
    const needle = query.toLowerCase().split(/\s+/).filter(Boolean);
    const edges = Array.isArray(payload?.data?.posts?.edges) ? payload.data.posts.edges : [];

    // Filter developer-tools results honestly against the user query terms
    const items = edges
      // deno-lint-ignore no-explicit-any
      .map((edge: any) => edge?.node)
      // deno-lint-ignore no-explicit-any
      .filter((node: any) => {
        if (!node?.id || !node?.name || !node?.url) return false;
        const hay = `${node.name} ${node.tagline ?? ''} ${node.description ?? ''}`.toLowerCase();
        return needle.some((t) => hay.includes(t));
      })
      .slice(0, limit)
      // deno-lint-ignore no-explicit-any
      .map((node: any) => ({
        id: String(node.id),
        name: String(node.name),
        tagline: node.tagline ?? null,
        description: node.description ?? null,
        url: String(node.url),
        website: node.website ?? null,
        votesCount: typeof node.votesCount === 'number' ? node.votesCount : null,
        commentsCount: typeof node.commentsCount === 'number' ? node.commentsCount : null,
        createdAt: node.createdAt ?? null,
        topics: Array.isArray(node.topics?.edges)
          // deno-lint-ignore no-explicit-any
          ? node.topics.edges.map((e: any) => e?.node?.name).filter(Boolean)
          : [],
      }));

    return new Response(JSON.stringify({ status: 'ok', items }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  } catch {
    return new Response(
      JSON.stringify({ status: 'error', message: 'Product Hunt proxy failed.', items: [] }),
      { status: 200, headers: CORS_HEADERS },
    );
  }
});
