# frozen_string_literal: true

# BauplanUI trees for the tool catalogue.
module ToolsHelper
  def tool_filter_form(query:, status:)
    statuses = [["all", "All statuses"], ["available", "Available"], ["on_loan", "On loan"],
                ["in_repair", "In repair"], ["retired", "Retired"]]
    register_filters("tools", url: tools_path, query:, placeholder: "Name, code or category",
                     param: "status", selection: status, choices: statuses)
  end

  def tool_catalogue(tools, filtered:)
    if tools.empty?
      return {ui: :empty, title: "No tools match", description: "Try another name, code or status."} if filtered

      return {ui: :empty, title: "No tools yet", description: "Tools appear here once a manager adds them."}
    end

    {ui: :table, label: "Tools", hidden_label: true, presentation: :adaptive,
     note: pluralize(tools.size, "tool"),
     headers: [{label: "Tool", priority: :primary}, {label: "Asset code"}, {label: "Category"}, {label: "Status"}],
     rows: tools.map { |tool|
       [{ui: :link, label: tool.name, href: tool_path(tool)},
        {ui: :text, text: tool.code},
        {ui: :text, text: tool.category},
        status_badge(tool)]
     }}
  end

  # The next step for the tool's current state comes first and is the only primary.
  def tool_actions(tool)
    manager = current_operator.manager?
    actions = []

    case tool.status
    when "available"
      actions << {ui: :button, label: "Check out", variant: :primary, href: new_loan_path(tool_id: tool.id)}
      actions << {ui: :button, label: "Open repair", href: new_repair_path(tool_id: tool.id)} if manager
    when "on_loan"
      if (loan = tool.current_loan)
        actions << {ui: :button, label: "Return tool", variant: :primary, href: return_loan_path(loan)}
      end
    when "in_repair"
      if (repair = tool.current_repair)
        actions << {ui: :button, label: manager ? "Complete repair" : "View repair",
                    variant: manager ? :primary : :outline, href: repair_path(repair)}
      end
    end

    actions << {ui: :button, label: "Edit tool", variant: :ghost, href: edit_tool_path(tool)} if manager
    actions
  end

  def tool_facts(tool)
    items = [{term: "Status", content: status_badge(tool)}]

    if (loan = tool.current_loan)
      items << {term: "Borrowed by",
                content: {ui: :link, label: loan.member.name, href: member_path(loan.member)}}
      items << {term: "Due back", value: day(loan.due_on), detail: ("Overdue" if loan.overdue?)}.compact
    elsif (repair = tool.current_repair)
      items << {term: "Repair", content: note_lines(repair.issue, empty: "No issue recorded")}
      items << {term: "In repair since", value: day(repair.opened_on)}
    end

    items << {term: "Asset code", value: tool.code}
    items << {term: "Category", value: tool.category}
    items << {term: "Notes", content: note_lines(tool.notes, empty: "No notes")}

    {ui: :description_list, items: items}
  end

  def tool_loan_history(loans)
    return {ui: :empty, title: "No loans yet", variant: :plain, size: :sm} if loans.empty?

    {ui: :table, label: "Loan history", presentation: :adaptive,
     headers: [{label: "Member", priority: :primary}, {label: "Checked out"}, {label: "Due"}, {label: "Returned"}],
     rows: loans.map { |loan|
       [{ui: :link, label: loan.member.name, href: member_path(loan.member)},
        {ui: :link, label: day(loan.checked_out_on), href: loan_path(loan)},
        {ui: :text, text: day(loan.due_on)},
        loan.returned_on ? {ui: :text, text: day(loan.returned_on)} : status_badge(loan)]
     }}
  end

  def tool_repair_history(repairs)
    return {ui: :empty, title: "No repairs recorded", variant: :plain, size: :sm} if repairs.empty?

    {ui: :table, label: "Repair history", presentation: :adaptive,
     headers: [{label: "Issue", priority: :primary}, {label: "Opened"}, {label: "Completed"},
               {label: "Resolution", priority: :primary}],
     rows: repairs.map { |repair|
       [{ui: :link, label: repair.issue.presence || "Repair", href: repair_path(repair)},
        {ui: :text, text: day(repair.opened_on)},
        repair.completed_on ? {ui: :text, text: day(repair.completed_on)} : status_badge(repair),
        note_lines(repair.resolution, empty: "—")]
     }}
  end

  def tool_form(tool, url:, method:, submit:, cancel:)
    categories = Tool.distinct.order(:category).pluck(:category).select(&:present?)

    category = tool_field(tool, :category, "Category", required: true)
    category[:suggestions] = categories if categories.any?

    fields = [
      tool_field(tool, :name, "Tool name", required: true),
      tool_field(tool, :code, "Asset code", required: true, hint: "The code on the tool's label."),
      category,
      tool_field(tool, :notes, "Notes", ui: :textarea, rows: 5,
                 hint: "Parts, accessories or anything the desk should check.")
    ]
    if tool.persisted?
      fields << {ui: :checkbox, id: "tool_retired", name: "tool[retired]", label: "Retired",
                 checked: tool.retired?, hint: "Takes the tool out of lending. Not possible while it is on loan or in repair.",
                 error: tool.errors.full_messages_for(:retired).to_sentence.presence}.compact
    end
    fields << {ui: :cluster, children: [
      {ui: :button, type: :submit, variant: :primary, label: submit},
      {ui: :link, label: "Cancel", href: cancel}
    ]}

    {ui: :form, url: url, method: method, id: "tool-form", children: fields}
  end

  private

  def tool_field(tool, attribute, label, ui: :input, **props)
    {ui: ui, id: "tool_#{attribute}", name: "tool[#{attribute}]", label: label,
     value: tool.public_send(attribute).to_s,
     error: tool.errors.full_messages_for(attribute).to_sentence.presence, **props}.compact
  end

end
