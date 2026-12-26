module RepairsHelper
  def repair_tool_name(tool)
    "#{tool.name} (#{tool.code})"
  end

  def repair_blocked_reason(tool)
    case tool.status
    when "on_loan" then "It is on loan. Record the return before opening a repair."
    when "in_repair" then "It already has an open repair."
    when "retired" then "It has been retired."
    else "It is not available for repair."
    end
  end
end
