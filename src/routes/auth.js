export function registerAuthRoutes(router, authService, { requireUser } = {}) {
  router.post('/api/auth/signup', async (request, response) => {
    const result = await authService.signup(request.body);
    response.writeHead(201, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(result));
  });

  router.post('/api/auth/login', async (request, response) => {
    const result = await authService.login(request.body);
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(result));
  });

  router.get('/api/auth/me', async (request, response) => {
    const user = await requireUser(request);
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ user: await authService.getCurrentUser(user.id) }));
  });
}
