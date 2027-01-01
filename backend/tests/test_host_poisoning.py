"""La cabecera Host no puede alterar la ruta que ve la protección CSRF.

Starlette < 1.0.1 construía request.url con un Host sin validar, y el middleware decide
por request.url.path qué rutas quedan exentas.
"""
import pytest
from fastapi.testclient import TestClient

from app.main import app

HOSTS = ["testserver/api/auth/login?", "testserver/api/auth/login#", "testserver/api/support/request?x="]


@pytest.mark.parametrize("host", HOSTS)
def test_un_host_manipulado_no_salta_el_csrf(host):
    # Sin arrancar la aplicación: el rechazo tiene que llegar antes de tocar la base de datos
    respuesta = TestClient(app, raise_server_exceptions=False).post("/api/auth/logout-all", headers={"host": host})
    assert respuesta.status_code in (400, 403)
