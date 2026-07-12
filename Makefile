IMAGE ?= cf-tunnel-manager:local

.PHONY: help install lint typecheck format build docker run stop clean

help:
	@echo "Targets:"
	@echo "  install    Install server + web dependencies"
	@echo "  lint       Run eslint in both packages"
	@echo "  typecheck  Run tsc --noEmit in both packages"
	@echo "  format     Format code with prettier"
	@echo "  build      Build server + web"
	@echo "  docker     Build the Docker image ($(IMAGE))"
	@echo "  run        Run the image locally on :6374"
	@echo "  stop       Stop and remove the local container"

install:
	npm --prefix server install
	npm --prefix web install

lint:
	npm --prefix server run lint
	npm --prefix web run lint

typecheck:
	npm --prefix server run typecheck
	npm --prefix web run typecheck

format:
	npm --prefix server run format
	npm --prefix web run format

build:
	npm --prefix server run build
	npm --prefix web run build

docker:
	docker build -t $(IMAGE) .

run:
	docker run -d --name cf-tunnel-manager -p 6374:6374 \
		-v cf-tunnel-data:/data \
		-v /var/run/docker.sock:/var/run/docker.sock:ro \
		$(IMAGE)

stop:
	-docker rm -f cf-tunnel-manager
