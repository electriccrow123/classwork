from copilot.quests.manager import QuestManager


def test_quest_lifecycle_and_persistence(tmp_path):
    path = tmp_path / "q.json"
    qm = QuestManager(path)
    ev, q = qm.apply({"new": {"title": "Lantern", "story": "Find it",
                              "objectives": ["Go to river", "Find lantern"],
                              "setup_commands": ["place lantern 3 4"]}})
    assert ev == "created" and q.setup_commands == ["place lantern 3 4"]
    assert qm.apply({"complete_objective": 0})[0] == "progress"
    assert qm.apply({"complete_objective": 9})[0] == "none"
    assert qm.apply({"complete_objective": 1})[0] == "completed"
    assert qm.active is None
    again = QuestManager(path)
    assert again.quests[0].status == "completed"
    assert "Lantern" in again.summary()


def test_new_quest_replaces_active(tmp_path):
    qm = QuestManager(tmp_path / "q.json")
    qm.apply({"new": {"title": "A", "objectives": ["x"]}})
    qm.apply({"new": {"title": "B", "objectives": ["y"]}})
    assert qm.active.title == "B" and qm.quests[0].status == "abandoned"
