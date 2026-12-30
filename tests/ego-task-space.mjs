async function agentSpaces() {
  return (await listTaskSpaces()).filter((space) => space.ownership === "agent");
}

export async function withTaskSpace(name, run) {
  const existing = (await agentSpaces()).find((space) => space.name === name);
  let task = null;
  let failed = false;
  try {
    task = existing ? await useTaskSpace(name) : await createTaskSpace(name);
    return await run(task);
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    if (task) {
      try {
        await task.finish({ keep: [] });
      } catch (error) {
        if (!failed) throw error;
        console.error(`task cleanup failed for "${name}":`, error);
      }
    }
    const leaked = (await listTaskSpaces()).filter(
      (space) => space.ownership === "agent" && space.name === name,
    );
    if (leaked.length) {
      const message = `TaskSpace "${name}" was not closed (${leaked.length} left)`;
      if (!failed) throw new Error(message);
      console.error(message);
    }
  }
}
