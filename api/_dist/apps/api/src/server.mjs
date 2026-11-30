// Server entrypoint for Smart Parking API

import { createHttpServer } from './app.mjs';

const PORT = Number(process.env.PORT || 4000);
const { server } = createHttpServer();

server.listen(PORT, () => {
  console.log(`Smart Parking API running at http://localhost:${PORT}`);
});
