const API_URL = "https://task-manager-fw6n.onrender.com/api";
let tasks = [];


/* =========================
   GET TASKS FROM BACKEND
========================= */

async function loadTasks() {

    try {

        const response =
            await fetch(
                `${API_URL}/tasks`
            );

        if (!response.ok) {
            throw new Error("Failed to load tasks");
        }

        const data =
            await response.json();

        tasks =
            data.map(function(task) {

                return {
                    id: task.id,
                    name: task.text,
                    completed: task.completed
                };

            });

        renderTasks();

    } catch (error) {

        console.log(
            "Failed to connect to backend"
        );

    }
}


/* =========================
   ADD TASK
========================= */

async function addTask() {

    const input =
        document.getElementById(
            "taskInput"
        );

    const taskText =
        input.value.trim();

    if (taskText === "") {
        return;
    }

    try {

        const response =
            await fetch(
                `${API_URL}/tasks`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type":
                            "application/json"
                    },
                    body: JSON.stringify({
                        text: taskText
                    })
                }
            );

        if (!response.ok) {
            throw new Error("Failed to add task");
        }

        const data =
            await response.json();

        tasks.push({
            id: data.id,
            name: data.text,
            completed: data.completed
        });

        input.value = "";

        renderTasks();

        updateStats();

    } catch (error) {

        console.log(
            "Failed to add task"
        );

    }
}


/* =========================
   ENTER KEY
========================= */

document
    .getElementById("taskInput")
    .addEventListener(
        "keydown",
        function(event) {

            if (event.key === "Enter") {
                addTask();
            }

        }
    );


/* =========================
   COMPLETE TASK
========================= */

async function toggleTask(id) {

    const task =
        tasks.find(
            function(item) {
                return item.id === id;
            }
        );

    if (!task) {
        return;
    }

    try {

        const response =
            await fetch(
                `${API_URL}/tasks/${id}/toggle`,
                {
                    method: "PUT"
                }
            );

        if (!response.ok) {
            throw new Error(
                "Failed to toggle task"
            );
        }

        const data =
            await response.json();

        task.completed =
            data.completed;

        renderTasks();

        updateStats();

    } catch (error) {

        console.log(
            "Failed to toggle task"
        );

    }
}


/* =========================
   EDIT TASK
========================= */

async function editTask(id) {

    const task =
        tasks.find(
            function(item) {
                return item.id === id;
            }
        );

    if (!task) {
        return;
    }

    const newName =
        prompt(
            "Edit task:",
            task.name
        );

    if (newName === null) {
        return;
    }

    const trimmedName =
        newName.trim();

    if (trimmedName === "") {
        return;
    }

    try {

        const response =
            await fetch(
                `${API_URL}/tasks/${id}`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type":
                            "application/json"
                    },
                    body: JSON.stringify({
                        text: trimmedName
                    })
                }
            );

        if (!response.ok) {
            throw new Error(
                "Failed to edit task"
            );
        }

        const data =
            await response.json();

        task.name =
            data.text;

        renderTasks();

    } catch (error) {

        console.log(
            "Failed to edit task"
        );

    }
}


/* =========================
   DELETE TASK
========================= */

async function deleteTask(id) {

    const confirmed =
        confirm(
            "Delete this task?"
        );

    if (!confirmed) {
        return;
    }

    try {

        const response =
            await fetch(
                `${API_URL}/tasks/${id}`,
                {
                    method: "DELETE"
                }
            );

        if (!response.ok) {
            throw new Error(
                "Failed to delete task"
            );
        }

        tasks =
            tasks.filter(
                function(item) {
                    return item.id !== id;
                }
            );

        renderTasks();

        updateStats();

    } catch (error) {

        console.log(
            "Failed to delete task"
        );

    }
}


/* =========================
   RENDER TASKS
========================= */

function renderTasks() {

    const taskList =
        document.getElementById(
            "taskList"
        );

    taskList.innerHTML = "";


    if (tasks.length === 0) {

        taskList.innerHTML = "";

        return;
    }


    tasks
        .filter(
            function(task) {
                return (
                    task.name &&
                    task.name.trim() !== ""
                );
            }
        )
        .forEach(
            function(task) {

                const taskItem =
                    document.createElement(
                        "div"
                    );

                taskItem.className =
                    "task-item";


                taskItem.innerHTML = `

                    <div class="task-left">

                        <span
                            class="task-name
                            ${
                                task.completed
                                ? "completed"
                                : ""
                            }"
                        >
                            ${escapeHTML(
                                task.name
                            )}
                        </span>

                    </div>


                    <div class="task-actions">

                      <button
    type="button"
    class="complete-btn"
    onclick="
        toggleTask(
            ${task.id}
        )
    "
                            title="Complete"
                        >
                            ✓
                        </button>


                        <button
                            type="button"

                            class="edit-btn"
                            onclick="
                                editTask(
                                    ${task.id}
                                )
                            "
                            title="Edit"
                        >
                            ✎
                        </button>


                        <button
                            type="button"

                            class="delete-btn"
                            onclick="
                                deleteTask(
                                    ${task.id}
                                )
                            "
                            title="Delete"
                        >
                            🗑
                        </button>

                    </div>

                `;


                taskList.appendChild(
                    taskItem
                );

            }
        );
}


/* =========================
   ESCAPE HTML
========================= */

function escapeHTML(text) {

    const div =
        document.createElement(
            "div"
        );

    div.textContent = text;

    return div.innerHTML;
}


/* =========================
   UPDATE STAR COUNTS
========================= */

async function updateStats() {

    try {

        const response =
            await fetch(
                `${API_URL}/stats`
            );

        if (!response.ok) {
            throw new Error(
                "Failed to get statistics"
            );
        }

        const data =
            await response.json();


        const totalStarsElement =
            document.getElementById(
                "totalStars"
            );

        if (totalStarsElement) {

            totalStarsElement.textContent =
                data.totalStars;
        }


        const sideTotalStars =
            document.getElementById(
                "sideTotalStars"
            );

        if (sideTotalStars) {

            sideTotalStars.textContent =
                data.totalStars;
        }


        const weekStars =
            document.getElementById(
                "weekStars"
            );

        if (weekStars) {

            weekStars.textContent =
                data.weekStars;
        }


        const monthStars =
            document.getElementById(
                "monthStars"
            );

        if (monthStars) {

            monthStars.textContent =
                data.monthStars;
        }

    } catch (error) {

        console.log(
            "Failed to update statistics"
        );

    }
}


/* =========================
   DISPLAY CURRENT DATE
========================= */

function displayCurrentDate() {

    const dateElement =
        document.getElementById(
            "currentDate"
        );

    if (!dateElement) {
        return;
    }

    const today =
        new Date();

    const options = {
        day: "numeric",
        month: "long",
        year: "numeric"
    };

    dateElement.textContent =
        today.toLocaleDateString(
            "en-IN",
            options
        );
}


/* =========================
   LOAD WEBSITE
========================= */

async function loadWebsite() {

    await loadTasks();

    await updateStats();

    displayCurrentDate();
}


loadWebsite();