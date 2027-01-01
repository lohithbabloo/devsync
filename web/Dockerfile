FROM node:18-alpine as build

WORKDIR /app

COPY package.json .

RUN npm install

COPY public ./public
COPY src ./src
COPY postcss.config.js tailwind.config.js ./
ARG REACT_APP_AUTH_MODE=legacy
ARG REACT_APP_AUTHIFY_URL
ARG REACT_APP_AI_BASE_URL

RUN npm run build

FROM nginx:alpine

COPY --from=build /app/build /usr/share/nginx/html

COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
