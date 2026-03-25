// === Auto-dismiss alerts ===
document.querySelectorAll('.alert').forEach(alert => {
  setTimeout(() => {
    alert.style.transition = 'opacity 0.3s';
    alert.style.opacity = '0';
    setTimeout(() => alert.remove(), 300);
  }, 5000);
});

// === Tab switching ===
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
    const target = document.getElementById('tab-' + tab);
    if (target) target.classList.add('active');
  });
});

// === Assignment form: Cascading dropdowns ===
const categorySelect = document.getElementById('category_select');
const itemSelect = document.getElementById('item_id');
const itemInfo = document.getElementById('item_info');
const assigneeSelect = document.getElementById('assigned_to_id');
const assignTypeRadios = document.querySelectorAll('input[name="assigned_to_type"]');
const assignDateInput = document.getElementById('assign_date');

// Set default assign date to today
if (assignDateInput && !assignDateInput.value) {
  assignDateInput.value = new Date().toISOString().split('T')[0];
}

// Category -> Items dropdown (individual items, not quantity-based)
if (categorySelect) {
  categorySelect.addEventListener('change', async () => {
    const catId = categorySelect.value;
    itemSelect.innerHTML = '<option value="">Loading...</option>';
    itemSelect.disabled = true;
    if (itemInfo) itemInfo.textContent = '';

    if (!catId) {
      itemSelect.innerHTML = '<option value="">Select category first...</option>';
      return;
    }

    try {
      const res = await fetch(`/api/items-by-category/${catId}`);
      const items = await res.json();

      if (items.length === 0) {
        itemSelect.innerHTML = '<option value="">No available items in this category</option>';
      } else {
        itemSelect.innerHTML = '<option value="">Select item...</option>';
        items.forEach(item => {
          const opt = document.createElement('option');
          opt.value = item.id;
          let label = item.name;
          if (item.asset_tag) label += ` [${item.asset_tag}]`;
          if (item.location) label += ` - ${item.location}`;
          opt.textContent = label;
          opt.dataset.location = item.location || '';
          opt.dataset.condition = item.condition || '';
          opt.dataset.serial = item.serial_number || '';
          itemSelect.appendChild(opt);
        });
        itemSelect.disabled = false;
      }
    } catch (err) {
      itemSelect.innerHTML = '<option value="">Error loading items</option>';
    }
  });

  // Show item info on selection
  if (itemSelect) {
    itemSelect.addEventListener('change', () => {
      const selected = itemSelect.options[itemSelect.selectedIndex];
      if (selected && selected.value) {
        const parts = [];
        if (selected.dataset.location) parts.push(`Location: ${selected.dataset.location}`);
        if (selected.dataset.condition) parts.push(`Condition: ${selected.dataset.condition}`);
        if (selected.dataset.serial) parts.push(`S/N: ${selected.dataset.serial}`);
        if (itemInfo) itemInfo.textContent = parts.join(' | ');
      } else {
        if (itemInfo) itemInfo.textContent = '';
      }
    });
  }
}

// Assignment type -> Assignee dropdown
function loadAssignees() {
  const selectedType = document.querySelector('input[name="assigned_to_type"]:checked');
  if (!selectedType || !assigneeSelect) return;

  const type = selectedType.value;
  assigneeSelect.innerHTML = '<option value="">Loading...</option>';

  fetch(`/api/assignees/${type}`)
    .then(res => res.json())
    .then(data => {
      if (data.length === 0) {
        assigneeSelect.innerHTML = `<option value="">No ${type === 'division' ? 'divisions' : 'personnel'} found. Import first.</option>`;
      } else {
        assigneeSelect.innerHTML = `<option value="">Select ${type === 'division' ? 'division' : 'person'}...</option>`;
        data.forEach(item => {
          const opt = document.createElement('option');
          opt.value = item.id;
          if (type === 'division') {
            opt.textContent = item.department ? `${item.name} (${item.department})` : item.name;
          } else {
            opt.textContent = item.division_name
              ? `${item.name} - ${item.division_name}${item.employee_id ? ' (' + item.employee_id + ')' : ''}`
              : `${item.name}${item.employee_id ? ' (' + item.employee_id + ')' : ''}`;
          }
          assigneeSelect.appendChild(opt);
        });
      }
    })
    .catch(() => {
      assigneeSelect.innerHTML = '<option value="">Error loading list</option>';
    });
}

if (assignTypeRadios.length > 0) {
  assignTypeRadios.forEach(radio => {
    radio.addEventListener('change', loadAssignees);
  });
  loadAssignees();
}
