import unittest
from unittest.mock import patch

from kubernetes import config

# Import the notebook serializer without needing Kubernetes credentials.
with patch.object(config, "load_incluster_config"):
    from apps.common import utils


def notebook(name, **container_fields):
    container = {
        "image": "example.invalid/notebook:latest",
        "resources": {"requests": {"cpu": "1", "memory": "1Gi"}},
        **container_fields,
    }
    return {
        "metadata": {
            "name": name,
            "namespace": "test-notebooks",
            "creationTimestamp": "2026-01-01T00:00:00Z",
        },
        "spec": {"template": {"spec": {"containers": [container]}}},
    }


class TestNotebookVolumeMounts(unittest.TestCase):
    @patch.object(utils.status, "process_status", return_value={})
    @patch.object(utils, "process_gpus", return_value={"count": 0, "message": ""})
    def test_mixed_notebook_list_preserves_existing_mounts(self, _gpus, _status):
        items = [
            notebook("no-mounts"),
            notebook("mounted", volumeMounts=[{"name": "work", "mountPath": "/work"}]),
            notebook("explicitly-empty", volumeMounts=[]),
        ]
        result = [utils.notebook_dict_from_k8s_obj(item) for item in items]
        self.assertEqual(
            [(item["name"], item["volumes"]) for item in result],
            [("no-mounts", []), ("mounted", ["work"]), ("explicitly-empty", [])],
        )


if __name__ == "__main__":
    unittest.main()
