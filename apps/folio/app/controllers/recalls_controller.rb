class RecallsController < ApplicationController
  def create
    @estimate = Estimate.find(params.expect(:estimate_id))
    @estimate.recall!(by: current_user, revision: params[:revision])
    redirect_to @estimate, status: :see_other, notice: "#{@estimate.reference} is a draft again"
  rescue Estimate::Conflict
    @estimate.reload
    @refused = "This estimate was not brought back"
    render "estimates/show", status: :conflict
  end
end
