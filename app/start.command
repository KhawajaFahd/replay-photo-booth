#!/bin/sh
# Double-click to start the booth on this Mac.
cd "$(dirname "$0")" || exit 1
npm run build || exit 1
(sleep 2; open http://localhost:4600; open http://localhost:4600/admin) &
exec npm start
