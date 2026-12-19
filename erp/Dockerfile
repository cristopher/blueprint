FROM node:22-bookworm-slim
WORKDIR /app
COPY server.cjs package.json ./
COPY public ./public
RUN mkdir data && chown node:node data
USER node
ENV HOST=0.0.0.0
EXPOSE 3910
HEALTHCHECK --interval=5s --timeout=3s --retries=5 CMD node -e "fetch('http://localhost:3910/health').then(r=>process.exit(r.ok?0:1))"
CMD ["node", "server.cjs"]
